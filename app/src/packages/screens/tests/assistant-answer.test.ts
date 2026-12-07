// ILMU's answer always becomes something the app can run or say honestly (diagnosis 2026-12-07,
// result/research/2026-12-07-ilmu-assistant-diagnosis.md). The examples are answers ILMU (ilmu-mini-v3.3) really gave.
import { describe, expect, it } from "vitest";
import { askIlmuAssistant, readIlmuAnswer, readIlmuReport, reportIlmuRun } from "../assistant.js";

const answer = (value: unknown) => JSON.stringify(value);

describe("reading ILMU's answer", () => {
  it("runs what it says: words and steps come in one answer", () => {
    expect(readIlmuAnswer(answer({ say: "Opening Purchases.", steps: [{ action: "navigate", page: "purchases" }] }))).toEqual({
      say: "Opening Purchases.", steps: [{ action: "navigate", page: "purchases" }], promised: false,
    });
  });

  it("names the recipe for connecting the shop's data and for tomorrow's order", () => {
    expect(readIlmuAnswer(answer({ say: "好的", steps: [{ action: "recipe", name: "connect_data" }] }))?.steps).toEqual([{ action: "recipe", name: "connect_data" }]);
    expect(readIlmuAnswer(answer({ say: "好的", steps: [{ action: "recipe", name: "order_tomorrow" }] }))?.steps).toEqual([{ action: "recipe", name: "order_tomorrow" }]);
    expect(readIlmuAnswer(answer({ say: "", steps: [{ action: "recipe", name: "review_quotes" }] }))?.steps).toEqual([{ action: "recipe", name: "review_quotes" }]);
    expect(readIlmuAnswer(answer({ say: "", steps: [{ action: "recipe", name: "pay_suppliers" }] }))).toBeNull();
  });

  it("takes the steps out of the words when ILMU wrote them there", () => {
    const text = "好的，我来帮您连接 POS 系统和店铺的数据。\n\n让我先打开 Connections 页面：\n\n```json\n{\"type\":\"task\",\"steps\":[{\"action\":\"navigate\",\"page\":\"connections\"}]}\n```";
    expect(readIlmuAnswer(answer({ type: "reply", text }))).toEqual({
      say: "好的，我来帮您连接 POS 系统和店铺的数据。\n\n让我先打开 Connections 页面：", steps: [{ action: "navigate", page: "connections" }], promised: false,
    });
  });

  it("marks words that promise an action but carry no step, so the app never shows them as if done", () => {
    for (const text of [
      "I can help you open the Purchases report page. To do that, I'll navigate to the reports section and then to the purchases report. Let me execute that for you.",
      "I apologize for the confusion. I didn't actually open the page yet. Let me do that now for you.",
      "要帮您安排明天要跟供应商下的订单，我需要先查看您今天的订单情况，以及供应商的库存状态。让我先打开 Today 页面查看当前状态，然后打开 Orders 页面查看供应商订单。",
    ]) expect(readIlmuAnswer(answer({ type: "reply", text }))).toMatchObject({ steps: [], promised: true });
  });

  it("keeps a plain question or greeting as words only", () => {
    expect(readIlmuAnswer(answer({ say: "Which flour do you mean: bread flour or cake flour?", steps: [] }))).toEqual({
      say: "Which flour do you mean: bread flour or cake flour?", steps: [], promised: false,
    });
    expect(readIlmuAnswer(answer({ type: "reply", text: "Hello! What would you like to do?" }))).toMatchObject({ steps: [], promised: false });
  });

  it("still reads the older task answer", () => {
    expect(readIlmuAnswer(answer({ type: "task", steps: [{ action: "navigate", page: "buy" }] }))).toEqual({ say: "", steps: [{ action: "navigate", page: "buy" }], promised: false });
  });

  it("refuses what it cannot read or run", () => {
    expect(readIlmuAnswer("not json")).toBeNull();
    expect(readIlmuAnswer(answer({ say: "x", steps: [{ action: "navigate", page: "javascript:alert(1)" }] }))).toBeNull();
    expect(readIlmuAnswer(answer({ say: "", steps: [] }))).toBeNull();
  });
  it("takes the Suppliers the Owner named, and the goal, with a job", () => {
    expect(readIlmuAnswer(answer({ say: "好的", goal: "向 Alat Bakeri Global 下订单", steps: [{ action: "recipe", name: "order_tomorrow", suppliers: ["Alat Bakeri Global"] }] }))).toEqual({
      say: "好的", goal: "向 Alat Bakeri Global 下订单", promised: false, steps: [{ action: "recipe", name: "order_tomorrow", suppliers: ["Alat Bakeri Global"] }],
    });
    // An answer to a question is words only: it has no goal, even if ILMU wrote one.
    expect(readIlmuAnswer(answer({ say: "Butter lasts 4 days.", goal: "Answer", steps: [] }))).toEqual({ say: "Butter lasts 4 days.", steps: [], promised: false });
    expect(readIlmuAnswer(answer({ say: "", steps: [{ action: "recipe", name: "order_tomorrow", suppliers: [] }] }))).toBeNull();
  });
});

// "跟 alat 定 10 份 full cream milk powder 今天下午送达" (production, 2026-12-08): ILMU had no step for an item and a
// quantity the Owner names, so it could only ask for what the buy list held. Now it fills a purchase draft (Q65).
describe("a purchase the Owner dictates", () => {
  it("is read as a draft to prepare: Supplier, items, quantities, the day and a note", () => {
    const step = { action: "draft_purchase", supplier: "Alat Bakeri Global", items: [{ query: "Full cream milk powder 500 g", quantity: 10 }, { query: "butter", quantity: 2, by: "case" }], expectedOn: "2026-12-08", note: "Deliver this afternoon" };
    expect(readIlmuAnswer(answer({ say: "好的", goal: "向 Alat 订购", steps: [step] }))?.steps).toEqual([step]);
    expect(readIlmuAnswer(answer({ say: "ok", steps: [{ action: "draft_purchase", items: [{ query: "butter", quantity: 1 }] }] }))?.steps).toEqual([{ action: "draft_purchase", items: [{ query: "butter", quantity: 1 }] }]);
  });

  // Review D4: "... untuk esok" came back with the day inside the item, and the whole answer was thrown away.
  it("is still read when ILMU puts the day or the note inside an item", () => {
    const written = { action: "draft_purchase", supplier: "Sejuk Dairy Supplies", items: [{ query: "whipping cream", quantity: 3, by: "case", expectedOn: "2026-12-09", note: "Morning" }] };
    expect(readIlmuAnswer(answer({ say: "Baik", steps: [written] }))?.steps).toEqual([
      { action: "draft_purchase", supplier: "Sejuk Dairy Supplies", items: [{ query: "whipping cream", quantity: 3, by: "case" }], expectedOn: "2026-12-09", note: "Morning" },
    ]);
  });

  it("asks ILMU once more, with the reason, when its answer cannot be read", async () => {
    const asked: string[] = [];
    const answers = [answer({ say: "ok", steps: [{ action: "draft_purchase", items: [{ query: "butter", quantity: 200000 }] }] }), answer({ say: "一张采购单每项最多 100000。", steps: [] })];
    const send = (async (_url: unknown, init?: RequestInit) => {
      asked.push(JSON.parse(String(init?.body)).messages.at(-1).content);
      return new Response(JSON.stringify({ choices: [{ message: { content: answers.shift() } }] }));
    }) as typeof fetch;
    expect(await askIlmuAssistant([{ role: "user", content: "订 200000 包牛油" }], { apiKey: "k", send })).toEqual({ say: "一张采购单每项最多 100000。", steps: [], promised: false });
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain("The app could not read your answer (steps.0.items.0.quantity");
  });

  it("is refused without an item, with a quantity of 0, or with a date that is not a day", () => {
    expect(readIlmuAnswer(answer({ say: "ok", steps: [{ action: "draft_purchase", supplier: "Alat", items: [] }] }))).toBeNull();
    expect(readIlmuAnswer(answer({ say: "ok", steps: [{ action: "draft_purchase", items: [{ query: "butter", quantity: 0 }] }] }))).toBeNull();
    expect(readIlmuAnswer(answer({ say: "ok", steps: [{ action: "draft_purchase", items: [{ query: "butter", quantity: 1 }], expectedOn: "this afternoon" }] }))).toBeNull();
  });
});

// The shop's numbers go to ILMU with every message, so a question gets an answer and not a page (grilling-log Q63).
describe("what ILMU is given and what it reports", () => {
  const reply = (content: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }));

  it("sends the shop's facts and asks the stronger model", async () => {
    const sent: { model: string; messages: { role: string; content: string }[] }[] = [];
    const send = (async (_url: unknown, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return reply({ say: "Butter lasts 4 days.", steps: [] });
    }) as typeof fetch;
    const plan = await askIlmuAssistant([{ role: "user", content: "How long does the butter last?" }], { apiKey: "k", facts: "PRODUCTS\n- Butter | 14 | 3.5/day | 4 days", send });
    expect(plan).toEqual({ say: "Butter lasts 4 days.", steps: [], promised: false });
    expect(sent[0]!.model).toBe("ilmu-v3.1");
    expect(sent[0]!.messages[0]!.content).toContain("FACTS\nPRODUCTS\n- Butter | 14 | 3.5/day | 4 days");
  });

  it("reports a run against the request: steps that ran are not the same as the job being done", async () => {
    let asked = "";
    const send = (async (_url: unknown, init?: RequestInit) => {
      asked = JSON.parse(String(init?.body)).messages[1].content;
      return reply({ say: "询价已发出，等供应商回复。", met: false });
    }) as typeof fetch;
    const report = await reportIlmuRun({
      request: "帮我跟 Alat Bakeri Global 下订单",
      steps: [{ label: "Open What to buy", state: "done" }, { label: "Approve the price limits", state: "skipped" }],
      notes: ["Quote request made for:\nAlat Bakeri Global: Round cake tin"],
    }, { apiKey: "k", send });
    expect(report).toEqual({ say: "询价已发出，等供应商回复。", met: false });
    expect(asked).toContain("The owner asked: 帮我跟 Alat Bakeri Global 下订单");
    expect(asked).toContain("1. [done] Open What to buy");
    expect(asked).toContain("2. [skipped] Approve the price limits");
    expect(asked).toContain("Alat Bakeri Global: Round cake tin");
  });

  it("refuses a report it cannot read", () => {
    expect(readIlmuReport("not json")).toBeNull();
    expect(readIlmuReport(JSON.stringify({ say: "Done." }))).toBeNull();
    expect(readIlmuReport(JSON.stringify({ say: "", met: true }))).toBeNull();
  });
});
