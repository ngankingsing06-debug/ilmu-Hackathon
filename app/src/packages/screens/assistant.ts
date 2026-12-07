import { z } from "zod";
import { MAX_PLANNED } from "./lib/types.js";
export { MAX_PLANNED } from "./lib/types.js";

export const ASSISTANT_PAGES = {
  today: ["/owner", "Today"],
  catalog: ["/owner/workspace", "Catalog"],
  restock: ["/owner/replenishment", "Restock"],
  buy: ["/owner/buy", "Buy"],
  review: ["/owner/ready", "Review order"],
  orders: ["/owner/orders", "Orders"],
  purchases: ["/owner/orders?view=suppliers", "Purchases"],
  returns: ["/owner/orders?view=returns", "Returns"],
  reports: ["/owner/workspace?view=reports", "Reports"],
  actions: ["/owner/workspace?view=actions", "Actions"],
  connections: ["/owner/workspace?view=connections", "Connections"],
  suppliers: ["/owner/suppliers", "Suppliers"],
  staff: ["/owner/staff", "Staff"],
  setup: ["/owner/setup", "Setup"],
  shop: ["/owner/shop", "Shop page"],
} as const;

const packs = z.number().int().min(0).max(MAX_PLANNED);
const product = z.string().trim().min(1).max(200);
const pickupNumber = z.string().trim().toUpperCase().regex(/^SV-\d{1,8}$/);
export const ilmuStep = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("navigate"), page: z.enum(Object.keys(ASSISTANT_PAGES) as [keyof typeof ASSISTANT_PAGES, ...(keyof typeof ASSISTANT_PAGES)[]]) }),
  z.strictObject({ action: z.literal("catalog"), query: product }),
  z.strictObject({ action: z.literal("order"), number: z.string().trim().toUpperCase().regex(/^(SV|PO)-\d{1,8}$/) }),
  z.strictObject({ action: z.literal("orders"), view: z.enum(["customers", "suppliers"]), status: z.enum(["all", "active", "closed", "incoming"]).optional(), days: z.union([z.literal(0), z.literal(1), z.literal(7)]).optional(), query: z.string().trim().min(1).max(100).optional() }),
  z.strictObject({ action: z.literal("set_restock"), query: product, planned: packs }),
  z.strictObject({ action: z.literal("adjust_restock"), query: product, delta: z.number().int().min(-MAX_PLANNED).max(MAX_PLANNED) }),
  z.strictObject({ action: z.literal("pickup_ready"), number: pickupNumber }),
  // A purchase the Owner dictates (grilling-log Q65): the Supplier, items and quantities become a manual purchase
  // draft, and the review page opens. Sending or recording stays the Owner's tap there.
  z.strictObject({
    action: z.literal("draft_purchase"),
    supplier: z.string().trim().min(1).max(120).optional(),
    items: z.array(z.strictObject({ query: product, quantity: z.number().positive().max(100_000), by: z.enum(["unit", "case"]).optional() })).min(1).max(20),
    expectedOn: z.iso.date().optional(),
    note: z.string().trim().min(1).max(300).optional(),
  }),
  // A recipe: a fixed run of real clicks on the Owner's pages, shown with the cursor (grilling-log Q60, Q61).
  // `suppliers` (order_tomorrow only): ask only these Suppliers, by the names in the facts (Q63).
  z.strictObject({ action: z.literal("recipe"), name: z.enum(["connect_data", "order_tomorrow", "review_quotes"]), suppliers: z.array(z.string().trim().min(1).max(120)).min(1).max(10).optional() }),
]);
const say = z.string().trim().max(1500);
const steps = z.array(ilmuStep).max(8);
/** ILMU's answer: what to say and what to do, together (the older reply/task answers are still read). */
const answerShape = z.union([
  z.strictObject({ say, steps, goal: z.string().trim().max(160).optional() }),
  z.strictObject({ type: z.literal("task"), steps: steps.min(1) }),
  z.strictObject({ type: z.literal("reply"), text: say.min(1) }),
]);

export const ilmuMessages = z.array(z.strictObject({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(1800),
})).min(1).max(9).refine((messages) => messages.at(-1)?.role === "user");

export const restockProposal = z.strictObject({
  action: z.literal("restock"), product, date: z.iso.date(), previous: packs, planned: packs,
});
export const ilmuProposal = z.discriminatedUnion("action", [restockProposal,
  z.strictObject({ action: z.literal("pickup_ready"), number: pickupNumber }),
]);

export type IlmuMessage = z.infer<typeof ilmuMessages>[number];
export type IlmuStep = z.infer<typeof ilmuStep>;
export type IlmuProposal = z.infer<typeof ilmuProposal>;
/** `promised`: the words say ILMU will do something, but no step came with them; the app must not show them as done. */
export type IlmuPlan = { say: string; steps: IlmuStep[]; promised: boolean; /** What the Owner wants done, in a few words (the run card's title). */ goal?: string };
export type IlmuPlanAnswer = { ok: true; plan: IlmuPlan } | { ok: false; message: string };
export type IlmuAnswer =
  | { ok: false; message: string }
  | { ok: true; message: string; href?: string; proposal?: IlmuProposal };

const SYSTEM = [
  "You are the store owner's ILMU assistant inside Stockvia, a Malaysian baking ingredient retailer's app.",
  'Write "say" and "goal" in the language of the latest message from the owner: Simplified Chinese when it has Chinese characters (even mixed with English words), Malay for Malay, English for English. Keep product, Supplier and page names as they are. Never mention step, action or recipe names such as order_tomorrow. An English message gets an English answer and a Malay message a Malay one, whatever language the examples here are in. Examples: "Open purchases" → {"say":"Opening Purchases.","steps":[{"action":"navigate","page":"purchases"}]}; "Tolong pesan daripada Kedai Satu" → {"say":"Baik, saya sediakan permintaan sebut harga untuk Kedai Satu.","goal":"Pesan daripada Kedai Satu","steps":[{"action":"recipe","name":"order_tomorrow","suppliers":["Kedai Satu"]}]}; "帮我跟 Kedai Satu 下订单" → the same steps with "say" and "goal" in Chinese.',
  'Respond with a plain JSON object only: {"say":"...","steps":[...]}. "say" is one or two short sentences for the owner. "steps" holds 0 to 8 supported actions in the order requested; the app runs them one by one, pausing at each change for confirmation. Include the requested destination after a change. Steps that already open the appropriate page do not need an extra navigation first unless the user specifically asked to see that page first.',
  'Whenever "say" offers to open, show, change or do anything, the matching step MUST be in "steps" of the same answer. Never write "let me", "I will" or "我来" without the step. Never say something is done: the app adds a line starting with ✓ for each step that really ran, and only those happened.',
  'First understand what the owner wants: an answer, or a job done. FACTS at the end of these instructions are the shop\'s real numbers right now (stock, sales, the buy list by Supplier, quotes, customer orders, Suppliers). You do not see the page on the screen: FACTS and the results of your steps are all you know. When the owner asks a question (how much is left, how many days it lasts, what to buy, who supplies it, what sells, what is waiting, which purchase drafts are not sent yet and which purchase orders are on the way (from PURCHASE DRAFTS and PURCHASE ORDERS), who ordered from the shop, how many customer orders there are, what a customer bought: 有谁下单, 清点订单, 客户买了什么 are answered from CUSTOMER ORDERS, naming each order, its customer, items and total), answer it in "say" like a helpful colleague, with the real numbers from FACTS, and leave "steps" empty: do not open a page instead of answering. Days of stock left = sellable ÷ sold per day. If FACTS do not hold the answer, say what is missing; never guess a number.',
  'When the owner wants a job done, add "goal": a few words naming it (for example "Order from Alat Bakeri Global"), and the steps that really do it. Opening or filtering a page is a step only when the owner asked to see that page; it never stands in for doing the job. If no step can do the job, leave "steps" empty and say plainly what you cannot do yet and the nearest thing you can do. Only add steps for what the owner asked: when you suggest something else, offer it in words with "steps" empty and wait for the owner to say yes.',
  'Leave "steps" empty also to ask a specific question when a required target is ambiguous or missing, or to answer a greeting. Use context from earlier messages to resolve references when unambiguous.',
  'Recipes do a whole job with the real buttons, stopping where only the owner can act: {"action":"recipe","name":"connect_data"} connects the shop\'s POS and imports its own data (POS, Loyverse, sales history, the shop\'s data, setup, switching from sample data); {"action":"recipe","name":"order_tomorrow"} prepares the order with Suppliers (arrange or place orders, buy for tomorrow, ask Suppliers for quotes or prices): it asks every Supplier on the buy list in FACTS, or only the ones the owner names when you add "suppliers":["<Supplier name exactly as in FACTS>"] (order from, buy from, 跟…下订单, 跟…买). An order starts with a quote request; the owner taps Yes on the reply. If the named Supplier has nothing on the buy list in FACTS, say so and leave "steps" empty; {"action":"recipe","name":"review_quotes"} opens the Suppliers\' replies to choose and order (quotes, offers, replies, review order). Prefer a recipe over separate navigation for these jobs.',
  'When the owner names the item and how many to buy (order 10 of X from Y, 跟 Y 定 10 份 X, buy 2 cases of X), use {"action":"draft_purchase","supplier":"<Supplier name from FACTS>","items":[{"query":"<item name in English, as in PRODUCTS>","quantity":10}]}: it fills a purchase draft with exactly those items, also for items that are not on the BUY LIST, and opens it for the owner to review and send. Omit "supplier" when the owner names none. Add "by":"case" to an item counted in cases, cartons or boxes (箱, kotak, karton, dus): "3 kotak whipping cream" is {"query":"whipping cream","quantity":3,"by":"case"}. "expectedOn" and "note" belong to the step, never inside an item. When the words the owner used fit two or more PRODUCTS (for example "cake tin" with both a Round cake tin and a Log cake tin in PRODUCTS), do not pick one: leave "steps" empty and ask which, naming them. Never change a quantity the owner gave: if it is over 100000, say so and ask. Add "expectedOn":"YYYY-MM-DD" when the owner says when it should arrive (today is in FACTS), and put a time of day or any other request in "note" (for example "Deliver this afternoon"). Use order_tomorrow instead only when the owner names no item and wants what the BUY LIST suggests. Say in "say" that you are preparing the draft and that the owner sends it after checking; never say it is ordered.',
  `Available steps include {"action":"navigate","page":"..."}. Page keys: ${Object.keys(ASSISTANT_PAGES).join(", ")}.`,
  'Use {"action":"catalog","query":"..."} to find a product and show its actual Stockvia inventory. Use a short searchable product name. Translate the query to English if appropriate for the catalogue (牛油 → butter, 蒸发奶 → evaporated milk).',
  'Use {"action":"orders","view":"customers","status":"active","days":1,"query":"..."} to open filtered orders. View is customers or suppliers. Status is all, active, closed, or incoming (suppliers only). Days is 0 (all time), 1 (today), or 7 (last seven days). Status, days, and query are optional. Omit query unless the user specifies a search.',
  'Use {"action":"order","number":"SV-1041"} for a specified customer order or {"action":"order","number":"PO-0042"} for a specified purchase order. Use {"action":"pickup_ready","number":"SV-1041"} to mark a specified pickup ready after the owner confirms the goods are set aside. Never invent an order number.',
  `For restock, distinguish changing BY a quantity from changing TO a quantity. 'add/increase by N', '加/增加/多 N 包', 'tambah N pek' require {"action":"adjust_restock","query":"...","delta":N}. 'subtract/reduce by N', '减/减少/少 N 包', 'kurangkan N pek' require a negative delta. Example: '明天蒸发奶补货加 2 包，然后打开 Buy' becomes {"type":"task","steps":[{"action":"adjust_restock","query":"evaporated milk","delta":2},{"action":"navigate","page":"buy"}]}.`,
  `Only use {"action":"set_restock","query":"...","planned":20} when the user explicitly wants the final total, e.g. 'set it to 20 packs', '改成 20 包', 'tetapkan kepada 20 pek'. The final total is 0 to ${MAX_PLANNED}. Use one step per product and preserve distinguishing brands and sizes. Neither action places an order or changes physical inventory.`,
  'Messages you write yourself (send a message to, tell, notify or remind a Supplier or customer: 发消息, 通知, 告诉, beritahu, mesej), refunds (also when an order number is given), payments, permissions and physical stock changes are outside your available actions: for these "steps" MUST be empty, and a quote request or opening a page is not a substitute. For a refund say only that you cannot do it and that the owner handles the refund themselves: name no page, button or status for it. Say you cannot do it and who does (a Supplier is paid by the owner in their own bank app; the owner then marks the purchase order as paid on its page), and open nothing. Asking Suppliers for quotes and tapping Yes happen only through order_tomorrow and review_quotes, where the owner confirms.',
  "Never invent stock, orders, prices, payment or completed changes: numbers come from FACTS only. The BUY LIST in FACTS is everything to order now: for 'what should I buy', 'tomorrow's order' or the cost, give every Supplier on it and the grand total, whatever day each arrives.",
].join("\n");

// Words that offer an action ("Let me open…", "我来…", "Biar saya…"). With no step attached they are a promise nothing keeps.
const PROMISE = /\b(let me|i'll|i will|i am going to|i'm going to|i'll now)\b|让我|我来|我会|我先|我现在|马上为|这就|帮您打开|帮你打开|为您打开|\b(biar saya|saya akan)\b/i;

/** Steps ILMU wrote inside its words (a ```json block or a bare object), taken out, and the words without them. */
function stepsInWords(text: string): { say: string; steps: IlmuStep[] } | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced?.[1] ?? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  if (!raw.includes("steps")) return null;
  try {
    const inner = answerShape.safeParse(JSON.parse(raw));
    if (!inner.success || !("steps" in inner.data) || !inner.data.steps.length) return null;
    return { say: text.replace(fenced?.[0] ?? raw, "").trim(), steps: inner.data.steps };
  } catch {
    return null;
  }
}

/**
 * ILMU sometimes writes a draft_purchase's day or note inside an item (review 2026-12-08, D4: "for tomorrow" in
 * English and Malay was unreadable, so the whole answer was thrown away). They are moved up to the step.
 */
function tidy(value: unknown): unknown {
  if (!value || typeof value !== "object" || !Array.isArray((value as { steps?: unknown }).steps)) return value;
  const steps = (value as { steps: unknown[] }).steps.map((step) => {
    if (!step || typeof step !== "object" || (step as { action?: unknown }).action !== "draft_purchase" || !Array.isArray((step as { items?: unknown }).items)) return step;
    const out: Record<string, unknown> = { ...(step as Record<string, unknown>) };
    out.items = (out.items as unknown[]).map((item) => {
      if (!item || typeof item !== "object") return item;
      const { expectedOn, note, ...rest } = item as Record<string, unknown>;
      if (expectedOn !== undefined && out.expectedOn === undefined) out.expectedOn = expectedOn;
      if (note !== undefined && out.note === undefined) out.note = note;
      return rest;
    });
    return out;
  });
  return { ...(value as object), steps };
}

/** Why an answer could not be read, in words ILMU can act on; null when it can be read. */
export function whyUnreadable(content: string): string | null {
  let value: unknown;
  try {
    value = JSON.parse(content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
  } catch {
    return "it is not a JSON object";
  }
  const parsed = answerShape.safeParse(tidy(value));
  if (parsed.success) return null;
  const issue = parsed.error.issues.flatMap((i) => ("errors" in i && Array.isArray(i.errors) ? i.errors.flat() : [i])).find((i) => i.path?.length) ?? parsed.error.issues[0];
  return `${(issue?.path ?? []).join(".") || "the answer"}: ${issue?.message ?? "not in the described format"}`.slice(0, 300);
}

/** ILMU's raw answer → what the app says and runs; null when it cannot be read or holds a step the app does not have. */
export function readIlmuAnswer(content: string): IlmuPlan | null {
  let value: unknown;
  try {
    value = JSON.parse(content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
  } catch {
    return null;
  }
  const parsed = answerShape.safeParse(tidy(value));
  if (!parsed.success) return null;
  const data = parsed.data;
  let plan: { say: string; steps: IlmuStep[] } = "type" in data ? data.type === "task" ? { say: "", steps: data.steps } : { say: data.text, steps: [] } : { say: data.say, steps: data.steps };
  if (!plan.steps.length) plan = stepsInWords(plan.say) ?? plan;
  if (!plan.say && !plan.steps.length) return null;
  const goal = "goal" in data && data.goal && plan.steps.length ? { goal: data.goal } : {};
  return { ...plan, promised: !plan.steps.length && PROMISE.test(plan.say), ...goal };
}

/** A Chinese character: tells a Chinese message or answer from an English or Malay one. */
const HAN = /[\u4e00-\u9fff]/;

/** Understanding what the Owner wants needs the stronger model: `ilmu-mini` only matched words to pages (diagnosis 2026-12-08). */
export const ASSISTANT_MODEL = "ilmu-v3.1";

async function askOnce(messages: { role: string; content: string }[], { apiKey, model, send }: { apiKey: string; model?: string; send: typeof fetch }) {
  const response = await send("https://api.ilmu.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ model: model || ASSISTANT_MODEL, temperature: 0, max_tokens: 1000, response_format: { type: "json_object" }, messages }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = body.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : null;
}

export async function askIlmuAssistant(
  messages: IlmuMessage[],
  { apiKey, model, page, facts, send = fetch }: { apiKey: string; model?: string; page?: string; /** The shop's numbers now, as text. */ facts?: string; send?: typeof fetch },
): Promise<IlmuPlan | null> {
  try {
    const system = [SYSTEM, page ? `The current view is ${page}.` : "", `FACTS\n${facts?.trim() || "(none available now: say so if a number is asked for)"}`].filter(Boolean).join("\n");
    const asked = [{ role: "system", content: system }, ...messages];
    let first = await askOnce(asked, { apiKey, model, send });
    // An answer the app cannot read is sent back once with the reason, instead of "ILMU could not answer" (D4).
    const unreadable = first === null ? null : whyUnreadable(first);
    if (first !== null && unreadable) {
      first = await askOnce([...asked, { role: "assistant", content: first }, {
        role: "user", content: `The app could not read your answer (${unreadable}). Answer the owner's last message again, with only the fields and values described.`,
      }], { apiKey, model, send });
    }
    let plan = first === null ? null : readIlmuAnswer(first);
    // The owner's language is checked here, not left to the prompt (review r2, 1: English requests got Chinese answers).
    const asks = messages.at(-1)!.content;
    if (first !== null && plan && HAN.test(plan.say) !== HAN.test(asks)) {
      const again = await askOnce([...asked, { role: "assistant", content: first }, {
        role: "user", content: `Write the same answer again with "say" and "goal" in ${HAN.test(asks) ? "Simplified Chinese" : "the language of my message (English or Malay), with no Chinese characters"}. Keep "steps" exactly as they are.`,
      }], { apiKey, model, send });
      const redone = again === null ? null : readIlmuAnswer(again);
      if (redone && HAN.test(redone.say) === HAN.test(asks)) plan = { ...redone, steps: plan.steps };
    }
    if (!plan?.promised) return plan;
    // It offered to act but sent no step: ask once more for the step, or a plain "I can't do this yet".
    const again = await askOnce([...asked, { role: "assistant", content: first! }, {
      role: "user", content: 'Your "say" offers an action but "steps" is empty, so nothing would happen. Answer again with the steps for it, or say plainly that you cannot do it yet.',
    }], { apiKey, model, send });
    const second = again === null ? null : readIlmuAnswer(again);
    return second && !second.promised ? second : plan;
  } catch {
    return null;
  }
}

const reportShape = z.strictObject({ say: say.min(1), met: z.boolean() });
export type IlmuReport = z.infer<typeof reportShape>;
export const ilmuRan = z.strictObject({
  request: z.string().trim().min(1).max(1800),
  goal: z.string().trim().max(160).optional(),
  steps: z.array(z.strictObject({ label: z.string().trim().min(1).max(300), state: z.enum(["done", "skipped", "failed", "stopped", "pending"]) })).min(1).max(40),
  notes: z.array(z.string().trim().min(1).max(1800)).max(30),
});
export type IlmuRan = z.infer<typeof ilmuRan>;

const REPORT = [
  "You are the store owner's ILMU assistant inside Stockvia. The app has just run steps for the owner's request. Write the closing message.",
  'Respond with a plain JSON object only: {"say":"...","met":true|false}.',
  '"say": two to four short sentences, in the language of the owner\'s request: what was really done, what was found (use the numbers in the notes and FACTS), and what is still left and who does it (the owner, or waiting for Suppliers to reply). Claim only what the steps and notes show: a step that is failed, stopped, skipped or pending did not happen.',
  '"met": true only when what the owner asked for is completely done now. false when only a part was done, when it now waits for someone (a Supplier\'s reply, the owner\'s tap), when nothing matching was found, or when a step failed or was stopped. Opening or filtering a page does not complete a request to order, buy, pay, send or change something.',
].join("\n");

/** ILMU's closing message after a run: what really happened against what the Owner asked (grilling-log Q63); null when it cannot be read. */
export function readIlmuReport(content: string): IlmuReport | null {
  try {
    const parsed = reportShape.safeParse(JSON.parse(content.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function reportIlmuRun(
  ran: IlmuRan,
  { apiKey, model, facts, send = fetch }: { apiKey: string; model?: string; facts?: string; send?: typeof fetch },
): Promise<IlmuReport | null> {
  try {
    const happened = [
      `The owner asked: ${ran.request}`,
      ran.goal ? `Goal: ${ran.goal}` : "",
      "Steps:",
      ...ran.steps.map((step, i) => `${i + 1}. [${step.state}] ${step.label}`),
      ran.notes.length ? `Notes from the app while it ran:\n${ran.notes.map((note) => `- ${note}`).join("\n")}` : "",
      `FACTS (after the run)\n${facts?.trim() || "(none)"}`,
    ].filter(Boolean).join("\n");
    const content = await askOnce([{ role: "system", content: REPORT }, { role: "user", content: happened }], { apiKey, model, send });
    return content === null ? null : readIlmuReport(content);
  } catch {
    return null;
  }
}
