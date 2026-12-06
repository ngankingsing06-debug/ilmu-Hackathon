/**
 * Finding festival recipes on the web (ticket real-shop/15; ADR-0012 port with a stand-in). Assessed in
 * result/research/2026-12-06-recipe-search.md: Tavily first (`TAVILY_API_KEY`), Brave Search second
 * (`BRAVE_SEARCH_API_KEY`); with neither key, the stand-in: the team library (`STAND_IN_RECIPES`), and the
 * screens say so. Queries carry only a dish name ("pineapple tarts recipe"), never shop data.
 *
 * A model (ILMU, `ILMU_API_KEY`) reads each page and returns only the batch size and the ingredient list with
 * quantities, plus a product it proposes for a name code cannot match; code checks every number and every
 * proposal against the catalogue. Nothing but the ingredient list and the link is kept; no recipe text.
 */
import type { FestivalKey } from "./calendar.js";
import { STAND_IN_RECIPES, type Recipe, type RecipeLine } from "./recipes.js";

export interface RecipeHit {
  title: string;
  url: string;
  snippet: string;
  /** The page's text when the search service returns it (Tavily); else the app fetches it. */
  content: string | null;
  /** 0–1 from the service, when it gives one. */
  score: number | null;
}

export type SearchAnswer =
  | { kind: "found"; hits: RecipeHit[] }
  | { kind: "manual"; instructions: string }
  | { kind: "failed"; reason: string };

export type SearchLanguage = "en" | "ms" | "zh";

export interface RecipeSearch {
  service: "tavily" | "brave" | "stand-in";
  search(query: string, options?: { language?: SearchLanguage; max?: number }): Promise<SearchAnswer>;
}

type Fetch = typeof fetch;
type Env = Record<string, string | undefined>;

/** The dishes searched for each festival (the queries; the team picked them as the common home bakes). */
export const FESTIVAL_DISHES: Record<FestivalKey, string[]> = {
  cny: ["pineapple tarts", "kuih bangkit", "peanut cookies"],
  raya: ["almond london cookies", "biskut semperit", "tart nenas"],
  haji: [],
  "mid-autumn": ["baked mooncake lotus paste"],
  deepavali: ["murukku"],
  christmas: ["chocolate log cake"],
};

const failed = (reason: string): SearchAnswer => ({ kind: "failed", reason });

export function tavilySearch(apiKey: string, send: Fetch = fetch): RecipeSearch {
  return {
    service: "tavily",
    async search(query, options = {}) {
      try {
        const response = await send("https://api.tavily.com/search", {
          method: "POST",
          signal: AbortSignal.timeout(20_000),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            query, search_depth: "basic", topic: "general", max_results: options.max ?? 5, country: "malaysia",
            include_raw_content: "markdown", include_answer: false, include_images: false,
          }),
        });
        if (!response.ok) return failed(`Tavily answered ${response.status}`);
        const body = (await response.json()) as { results?: { title?: unknown; url?: unknown; content?: unknown; raw_content?: unknown; score?: unknown }[] };
        return {
          kind: "found",
          hits: (body.results ?? []).flatMap((r) => typeof r.url === "string" && /^https?:\/\//.test(r.url)
            ? [{ title: String(r.title ?? ""), url: r.url, snippet: String(r.content ?? ""), content: typeof r.raw_content === "string" ? r.raw_content : null, score: typeof r.score === "number" ? r.score : null }]
            : []),
        };
      } catch {
        return failed("Tavily could not be reached");
      }
    },
  };
}

const BRAVE_LANG: Record<SearchLanguage, string> = { en: "en", ms: "ms", zh: "zh-hans" };

export function braveSearch(apiKey: string, send: Fetch = fetch): RecipeSearch {
  return {
    service: "brave",
    async search(query, options = {}) {
      const url = new URL("https://api.search.brave.com/res/v1/web/search");
      url.searchParams.set("q", query);
      url.searchParams.set("country", "MY");
      url.searchParams.set("search_lang", BRAVE_LANG[options.language ?? "en"]);
      url.searchParams.set("count", String(options.max ?? 5));
      try {
        const response = await send(url.toString(), {
          method: "GET",
          signal: AbortSignal.timeout(20_000),
          headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
        });
        if (!response.ok) return failed(`Brave Search answered ${response.status}`);
        const body = (await response.json()) as { web?: { results?: { title?: unknown; url?: unknown; description?: unknown }[] } };
        return {
          kind: "found",
          hits: (body.web?.results ?? []).flatMap((r) => typeof r.url === "string" && /^https?:\/\//.test(r.url)
            ? [{ title: String(r.title ?? ""), url: r.url, snippet: String(r.description ?? "").replace(/<[^>]+>/g, ""), content: null, score: null }]
            : []),
        };
      } catch {
        return failed("Brave Search could not be reached");
      }
    },
  };
}

export const standInSearch: RecipeSearch = {
  service: "stand-in",
  async search() {
    return { kind: "manual", instructions: "Recipe search is not connected: kits come from the Stockvia team library." };
  },
};

/** Tavily when its key is set, else Brave, else the stand-in (the team library). */
export function recipeSearchFromEnv(env: Env, options: { fetch?: Fetch } = {}): RecipeSearch {
  const tavily = env.TAVILY_API_KEY?.trim();
  if (tavily) return tavilySearch(tavily, options.fetch);
  const brave = env.BRAVE_SEARCH_API_KEY?.trim();
  if (brave) return braveSearch(brave, options.fetch);
  return standInSearch;
}

// --- Reading a recipe page ------------------------------------------------------------------------------

export interface ReadRecipe {
  title: string;
  batch: { size: number; unit: "pieces" | "cakes" };
  ingredients: { name: string; amount: number; unit: "g" | "ml" | "pc" }[];
  /** ingredient name → a product name from the list given, for a name that differs from the shop's. */
  proposals: Record<string, string>;
}

export interface RecipeReader {
  read(page: { url: string; title: string; text: string }, context: { products: string[] }): Promise<{ ok: true; recipe: ReadRecipe } | { ok: false; reason: string }>;
}

const SYSTEM = [
  "You read one recipe web page for a baking-supplies shop. Answer in JSON only:",
  '{"title": string, "batch": {"size": number, "unit": "pieces"|"cakes"}, "ingredients": [{"name": string, "amount": number, "unit": "g"|"ml"|"pc"}], "proposals": {"<ingredient name>": "<product name>"}}',
  "Convert cups and spoons to g or ml as the page implies; eggs and whole items are pc. List ingredients only: no method, no story, no other text.",
  "In proposals, name a product from the given list only when an ingredient is clearly that product under another name; otherwise leave it out.",
  'If the page is not a recipe with quantities, answer {"title": "", "batch": {"size": 0, "unit": "pieces"}, "ingredients": [], "proposals": {}}.',
].join("\n");

/** Checks the model's answer: whole numbers in range, known units, proposals only for listed products. null: unusable. */
export function parseReadRecipe(raw: string, products: string[]): ReadRecipe | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const v = value as Partial<ReadRecipe> & { batch?: { size?: unknown; unit?: unknown } };
  const size = Number(v.batch?.size);
  if (!(Number.isFinite(size) && size >= 1 && size <= 1000)) return null;
  const unit = v.batch?.unit === "cakes" ? "cakes" : "pieces";
  const ingredients = (Array.isArray(v.ingredients) ? v.ingredients : []).flatMap((i) => {
    const name = typeof i?.name === "string" ? i.name.trim().slice(0, 60) : "";
    const amount = Number(i?.amount);
    return name && Number.isFinite(amount) && amount > 0 && amount <= 20_000 && ["g", "ml", "pc"].includes(i.unit as string)
      ? [{ name, amount: Math.round(amount * 10) / 10, unit: i.unit as "g" | "ml" | "pc" }]
      : [];
  });
  if (ingredients.length < 2) return null;
  const known = new Set(products);
  const proposals = Object.fromEntries(Object.entries(v.proposals && typeof v.proposals === "object" ? v.proposals : {})
    .filter(([k, p]) => typeof p === "string" && known.has(p) && ingredients.some((i) => i.name === k)));
  return { title: typeof v.title === "string" && v.title.trim() ? v.title.trim().slice(0, 80) : "Recipe", batch: { size: Math.round(size), unit }, ingredients, proposals };
}

export function ilmuRecipeReader(options: { apiKey: string; model?: string; baseUrl?: string; fetch?: Fetch }): RecipeReader {
  const send = options.fetch ?? fetch;
  return {
    async read(page, context) {
      try {
        const response = await send(`${options.baseUrl ?? "https://api.ilmu.ai/v1"}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(30_000),
          headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: options.model ?? "ilmu-mini-v3.3", response_format: { type: "json_object" }, temperature: 0,
            messages: [
              { role: "system", content: SYSTEM },
              { role: "user", content: `Products the shop sells:\n${context.products.join("\n")}\n\nPage: ${page.title} (${page.url})\n\n${page.text.slice(0, 20_000)}` },
            ],
          }),
        });
        if (!response.ok) return { ok: false, reason: `ILMU API answered ${response.status}` };
        const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
        const recipe = parseReadRecipe(body.choices?.[0]?.message?.content ?? "", context.products);
        return recipe ? { ok: true, recipe } : { ok: false, reason: "No ingredient list with quantities on that page" };
      } catch {
        return { ok: false, reason: "ILMU could not be reached" };
      }
    },
  };
}

export function recipeReaderFromEnv(env: Env, options: { fetch?: Fetch } = {}): RecipeReader | null {
  const apiKey = env.ILMU_API_KEY?.trim();
  return apiKey ? ilmuRecipeReader({ apiKey, model: env.ILMU_TEXT_MODEL?.trim() || undefined, fetch: options.fetch }) : null;
}

/** A page's text for the reader (Brave gives no content): honours the site's robots.txt for `*`, plain text, 20k characters. */
export async function fetchPageText(url: string, send: Fetch = fetch): Promise<string | null> {
  try {
    const page = new URL(url);
    const robots = await send(`${page.origin}/robots.txt`, { signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.text() : ""), () => "");
    if (disallowed(robots, page.pathname)) return null;
    const response = await send(url, { signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Stockvia recipe reader (ingredient lists only)" } });
    if (!response.ok) return null;
    const html = await response.text();
    return html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 20_000);
  } catch {
    return null;
  }
}

/** robots.txt rules for `User-agent: *` (prefix match, longest rule wins; Allow beats Disallow on a tie). */
export function disallowed(robots: string, path: string): boolean {
  let applies = false;
  const rules: { allow: boolean; prefix: string }[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const [key, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    if (/^user-agent$/i.test(key ?? "")) applies = value === "*";
    else if (applies && /^(dis)?allow$/i.test(key ?? "") && value) rules.push({ allow: /^allow$/i.test(key!), prefix: value });
  }
  const hit = rules.filter((r) => path.startsWith(r.prefix)).sort((a, b) => b.prefix.length - a.prefix.length || Number(b.allow) - Number(a.allow))[0];
  return hit ? !hit.allow : false;
}

export interface FoundRecipes {
  recipes: Recipe[];
  /** recipe key → ingredient → product name the model proposed. */
  proposals: Record<string, Record<string, string>>;
  using: "web" | "library";
  /** For the Owner: which service and why. */
  note: string;
}

/**
 * The recipes to plan kits from: one web recipe per dish (the first hit the reader can read), or the team
 * library when search is not connected, no model is set, or nothing usable came back.
 */
export async function findFestivalRecipes(input: {
  festival: FestivalKey; search: RecipeSearch; reader: RecipeReader | null; products: string[]; fetch?: Fetch;
}): Promise<FoundRecipes> {
  const library = (note: string): FoundRecipes => ({ recipes: STAND_IN_RECIPES.filter((r) => r.festivals.includes(input.festival)), proposals: {}, using: "library", note });
  if (input.search.service === "stand-in") return library("Recipe search is not connected: kits come from the Stockvia team library.");
  if (!input.reader) return library("Reading recipe pages needs ILMU (ILMU_API_KEY): kits come from the Stockvia team library.");
  const recipes: Recipe[] = [];
  const proposals: FoundRecipes["proposals"] = {};
  for (const dish of FESTIVAL_DISHES[input.festival]) {
    const answer = await input.search.search(`${dish} recipe`, { max: 5 });
    if (answer.kind !== "found") continue;
    for (const hit of answer.hits.slice(0, 3)) {
      const text = hit.content ?? (await fetchPageText(hit.url, input.fetch));
      if (!text) continue;
      const read = await input.reader.read({ url: hit.url, title: hit.title, text }, { products: input.products });
      if (!read.ok) continue;
      const key = `web-${dish.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
      const lines: RecipeLine[] = read.recipe.ingredients.map((i) => ({ kind: "food", name: i.name, amount: i.amount, unit: i.unit }));
      recipes.push({
        key, title: read.recipe.title, festivals: [input.festival], batch: read.recipe.batch,
        batchChoices: [1, 2, 3, 4].map((m) => m * read.recipe.batch.size), lines, difficulty: 2, popularity: hit.score,
        source: { kind: "web", url: hit.url, label: new URL(hit.url).hostname.replace(/^www\./, "") },
      });
      proposals[key] = read.recipe.proposals;
      break;
    }
  }
  if (!recipes.length) return library(`${input.search.service === "tavily" ? "Tavily" : "Brave Search"} found no readable recipe: kits come from the Stockvia team library.`);
  return { recipes, proposals, using: "web", note: `Recipes found with ${input.search.service === "tavily" ? "Tavily" : "Brave Search"} and read by ILMU: check each match before publishing.` };
}
