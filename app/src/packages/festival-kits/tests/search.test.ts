// Ticket real-shop/15: recipe search is a port (ADR-0012) chosen by environment keys (research note
// result/research/2026-12-06-recipe-search.md: Tavily, then Brave, else the team library). Each adapter is
// checked against a recording HTTP stub: the documented request, only the dish in the query, the answer read
// defensively. The model's reading is checked in code; its product proposals only for names code cannot match.
import { describe, expect, test } from "vitest";
import { planKit, type ShopItem } from "../index.js";
import {
  disallowed, findFestivalRecipes, parseReadRecipe, recipeReaderFromEnv, recipeSearchFromEnv,
  type RecipeReader, type RecipeSearch,
} from "../search.js";

function stub(answer: (url: string, init: RequestInit) => unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(answer(String(input), init)), { status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("choice by environment", () => {
  test("no key: the stand-in, and planning uses the team library without any network call", async () => {
    const { fetch, calls } = stub(() => ({}));
    const search = recipeSearchFromEnv({}, { fetch });
    expect(search.service).toBe("stand-in");
    const found = await findFestivalRecipes({ festival: "cny", search, reader: recipeReaderFromEnv({}, { fetch }), products: [], fetch });
    expect(found.using).toBe("library");
    expect(found.recipes.map((r) => r.key).sort()).toEqual(["kuih-bangkit", "peanut-cookies", "pineapple-tarts"]);
    expect(found.note).toMatch(/team library/);
    expect(calls).toHaveLength(0);
  });

  test("Tavily wins when both keys are set; Brave when only it is; a blank key counts as none", () => {
    expect(recipeSearchFromEnv({ TAVILY_API_KEY: "tvly-1", BRAVE_SEARCH_API_KEY: "b" }).service).toBe("tavily");
    expect(recipeSearchFromEnv({ BRAVE_SEARCH_API_KEY: "b" }).service).toBe("brave");
    expect(recipeSearchFromEnv({ TAVILY_API_KEY: "  " }).service).toBe("stand-in");
  });

  test("a search key without ILMU still uses the library and says why", async () => {
    const { fetch, calls } = stub(() => ({ results: [] }));
    const found = await findFestivalRecipes({ festival: "cny", search: recipeSearchFromEnv({ TAVILY_API_KEY: "tvly-1" }, { fetch }), reader: null, products: [] });
    expect(found).toMatchObject({ using: "library", note: expect.stringMatching(/ILMU/) });
    expect(calls).toHaveLength(0);
  });
});

describe("the adapters' requests", () => {
  test("Tavily: POST /search, Bearer key, Malaysia boost, page text asked for; the query is the dish only", async () => {
    const { fetch, calls } = stub(() => ({ results: [{ title: "Tarts", url: "https://example.my/tarts", content: "snippet", raw_content: "# Tarts\n250 g flour", score: 0.8 }, { title: "bad", url: "javascript:alert(1)" }] }));
    const answer = await recipeSearchFromEnv({ TAVILY_API_KEY: "tvly-secret" }, { fetch }).search("pineapple tarts recipe");
    expect(calls[0]!.url).toBe("https://api.tavily.com/search");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer tvly-secret");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ query: "pineapple tarts recipe", country: "malaysia", include_raw_content: "markdown", search_depth: "basic" });
    expect(answer).toEqual({ kind: "found", hits: [{ title: "Tarts", url: "https://example.my/tarts", snippet: "snippet", content: "# Tarts\n250 g flour", score: 0.8 }] });
  });

  test("Brave: GET with the subscription token header, country MY and the search language", async () => {
    const { fetch, calls } = stub(() => ({ web: { results: [{ title: "Bangkit", url: "https://example.my/b", description: "<strong>Kuih</strong> bangkit" }] } }));
    const answer = await recipeSearchFromEnv({ BRAVE_SEARCH_API_KEY: "brave-secret" }, { fetch }).search("kuih bangkit recipe", { language: "zh" });
    const url = new URL(calls[0]!.url);
    expect(url.origin + url.pathname).toBe("https://api.search.brave.com/res/v1/web/search");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ q: "kuih bangkit recipe", country: "MY", search_lang: "zh-hans" });
    expect((calls[0]!.init.headers as Record<string, string>)["X-Subscription-Token"]).toBe("brave-secret");
    expect(answer).toEqual({ kind: "found", hits: [{ title: "Bangkit", url: "https://example.my/b", snippet: "Kuih bangkit", content: null, score: null }] });
  });

  test("a refusal is a failure that never contains the key", async () => {
    const { fetch } = stub(() => ({ error: "bad key tvly-secret" }), 401);
    const answer = await recipeSearchFromEnv({ TAVILY_API_KEY: "tvly-secret" }, { fetch }).search("x");
    expect(answer).toEqual({ kind: "failed", reason: "Tavily answered 401" });
  });
});

describe("reading a page: code checks the model", () => {
  const products = ["SMP-Kampung Manis Coconut milk UHT 1 L", "SMP-Bintang Gandum Tapioca starch 500 g"];

  test("numbers, units and proposals are checked; a proposal for a product the shop does not list is dropped", () => {
    const read = parseReadRecipe(JSON.stringify({
      title: "Kuih Bangkit", batch: { size: 80, unit: "pieces" },
      ingredients: [{ name: "Sago flour", amount: 500, unit: "g" }, { name: "Santan", amount: 200, unit: "ml" }, { name: "Sugar", amount: -5, unit: "g" }, { name: "Pandan", amount: 3, unit: "leaf" }],
      proposals: { Santan: "SMP-Kampung Manis Coconut milk UHT 1 L", "Sago flour": "SMP-Imaginary sago 1 kg" },
    }), products);
    expect(read).toEqual({
      title: "Kuih Bangkit", batch: { size: 80, unit: "pieces" },
      ingredients: [{ name: "Sago flour", amount: 500, unit: "g" }, { name: "Santan", amount: 200, unit: "ml" }],
      proposals: { Santan: "SMP-Kampung Manis Coconut milk UHT 1 L" },
    });
    expect(parseReadRecipe("not json", products)).toBeNull();
    expect(parseReadRecipe(JSON.stringify({ title: "", batch: { size: 0 }, ingredients: [] }), products)).toBeNull();
  });

  test("from search to kit: the web recipe keeps only the list and the link, and a proposed match waits for the Owner", async () => {
    const search: RecipeSearch = { service: "tavily", search: async () => ({ kind: "found", hits: [{ title: "Bangkit", url: "https://www.example.my/bangkit", snippet: "", content: "page text", score: 0.9 }] }) };
    const reader: RecipeReader = {
      read: async () => ({ ok: true, recipe: { title: "Kuih Bangkit", batch: { size: 80, unit: "pieces" }, ingredients: [{ name: "Tapioca starch", amount: 500, unit: "g" }, { name: "Santan", amount: 200, unit: "ml" }], proposals: { Santan: products[0]! } } }),
    };
    const found = await findFestivalRecipes({ festival: "cny", search, reader, products });
    expect(found.using).toBe("web");
    const recipe = found.recipes[0]!;
    expect(recipe.source).toEqual({ kind: "web", url: "https://www.example.my/bangkit", label: "example.my" });
    expect(JSON.stringify(recipe)).not.toContain("page text");
    const catalogue: ShopItem[] = products.map((name, i) => ({ id: i + 1, name, category: null, price: i ? 2.3 : 11.9 }));
    const plan = planKit(recipe, { batch: 80, catalogue, proposals: { Santan: 1 } });
    expect(plan.lines.map((l) => [l.ingredient, l.how, l.confirmed])).toEqual([["Tapioca starch", "matched", true], ["Santan", "proposed", false]]);
    expect(planKit(recipe, { batch: 80, catalogue, proposals: { Santan: 1 }, confirmed: ["Santan"] }).lines[1]!.confirmed).toBe(true);
  });
});

describe("robots.txt", () => {
  test("a disallowed path is not fetched; Allow wins on a longer prefix", () => {
    const robots = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/recipes\n";
    expect(disallowed(robots, "/private/x")).toBe(true);
    expect(disallowed(robots, "/private/recipes/tarts")).toBe(false);
    expect(disallowed(robots, "/recipes")).toBe(false);
    expect(disallowed("", "/x")).toBe(false);
    // Same length: Allow wins.
    expect(disallowed(["User-agent: *", "Disallow: /r", "Allow: /r"].join("\n"), "/r/tarts")).toBe(false);
  });
});
