/**
 * In-memory connections for tests (ADR-0012): the same ports, no network. Every call is recorded in
 * `calls`; answers default to success and can be scripted per method (a test can make transport answer
 * with a stand-in's manual step, or a payout fail). A webhook is accepted only with the header
 * `x-memory-secret: memory-secret`, and its body (JSON) is the event as given.
 */
import type {
  PosFeed, PosReceipt, PosReceipts,
  CarrierRate, ConnectionStatus, Connections, CustomerPayment, Failed, Geocoder, ManualStep, SendResult, SupplierMessaging, SupplierPayout,
  Transport, TransportQuoted, Verified, WebhookRequest,
} from "./lib/ports.js";
import { SERVICES } from "./lib/choose.js";

type Result<F extends (...a: never[]) => Promise<unknown>> = Awaited<ReturnType<F>>;

export interface MemoryScript {
  send?: SendResult;
  quote?: TransportQuoted | ManualStep | Failed;
  book?: Result<Transport["book"]>;
  pay?: Result<SupplierPayout["pay"]>;
  createRequest?: Result<CustomerPayment["createRequest"]>;
  status?: Result<CustomerPayment["status"]>;
  rates?: CarrierRate[] | ManualStep | Failed;
  geocode?: Result<Geocoder["geocode"]>;
  /** Files a Supplier sent, by file id, for `messaging.download`. */
  files?: Record<string, Uint8Array>;
}

export interface MemoryCall {
  port: "messaging" | "transport" | "payout" | "payment" | "carriers" | "geocoder";
  method: string;
  args: unknown[];
}

export const MEMORY_WEBHOOK_SECRET = "memory-secret";

export function memoryConnections(script: MemoryScript = {}): Connections & { calls: MemoryCall[] } {
  const calls: MemoryCall[] = [];
  const count = { send: 0, quote: 0, book: 0, pay: 0, createRequest: 0 };
  const record = (port: MemoryCall["port"], method: string, args: unknown[]) => calls.push({ port, method, args: structuredClone(args) });
  function verify<T>(request: WebhookRequest): Verified<T> {
    if (request.headers.get("x-memory-secret") !== MEMORY_WEBHOOK_SECRET) return { ok: false, reason: "memory webhook secret is missing or wrong" };
    return { ok: true, event: JSON.parse(request.rawBody) as T };
  }

  const messaging: SupplierMessaging = {
    async send(to, text) {
      record("messaging", "send", [to, text]);
      return script.send ?? { kind: "sent", channel: "telegram", messageId: `m${++count.send}` };
    },
    startLink: (code) => `https://t.me/memory_bot?start=${encodeURIComponent(code)}`,
    async download(fileId, maxBytes) {
      record("messaging", "download", [fileId, maxBytes]);
      const bytes = script.files?.[fileId];
      if (!bytes) return { kind: "failed", reason: `memory has no file ${fileId}` };
      return bytes.length > maxBytes ? { kind: "failed", reason: `memory file ${fileId} is over ${maxBytes} bytes` } : { kind: "file", bytes };
    },
    async setWebhook(url) {
      record("messaging", "setWebhook", [url]);
      return { ok: true };
    },
    verifyWebhook: verify,
  };

  const transport: Transport = {
    async quote(trip) {
      record("transport", "quote", [trip]);
      const n = ++count.quote;
      return script.quote ?? { kind: "quoted", quotationId: `q${n}`, price: 20, currency: "MYR", expiresAt: "2099-01-01T00:00:00Z", distanceM: 5000, stopIds: [`s${n}a`, `s${n}b`] };
    },
    async book(order) {
      record("transport", "book", [order]);
      return script.book ?? { kind: "booked", orderId: `o${++count.book}`, shareLink: null };
    },
    async setWebhook(url) {
      record("transport", "setWebhook", [url]);
      return { ok: true };
    },
    verifyWebhook: verify,
  };

  const payout: SupplierPayout = {
    async pay(p) {
      record("payout", "pay", [p]);
      return script.pay ?? { kind: "submitted", id: `po${++count.pay}`, status: "processing" };
    },
    verifyWebhook: verify,
  };

  const payment: CustomerPayment = {
    async createRequest(r) {
      record("payment", "createRequest", [r]);
      const n = ++count.createRequest;
      return script.createRequest ?? { kind: "checkout", id: `pr${n}`, url: `https://pay.memory/pr${n}`, status: "pending" };
    },
    async status(id) {
      record("payment", "status", [id]);
      return script.status ?? { kind: "status", id, status: "pending", amount: null, currency: null, reference: null };
    },
    verifyWebhook: verify,
  };

  const rates = script.rates;
  const status: ConnectionStatus[] = SERVICES.map(({ service, label }) => ({ service, label, state: "test", until: null, missing: [] }));
  return {
    messaging,
    transport,
    payout,
    payment,
    carriers: {
      async rates(parcel) {
        record("carriers", "rates", [parcel]);
        return Array.isArray(rates) ? { kind: "rates", rates } : rates ?? { kind: "rates", rates: [] };
      },
    },
    geocoder: {
      async geocode(address) {
        record("geocoder", "geocode", [address]);
        return script.geocode ?? { kind: "found", lat: 3.1179, lng: 101.6215, formatted: address };
      },
    },
    status,
    calls,
  };
}

/**
 * An in-memory POS account for tests (design 37–43): the receipts a test puts in `receipts` are what the POS
 * keeps (`updatedAt` decides what a check since a time sees); `answer` makes every read fail or be refused,
 * like a POS that is down or a key that was deleted. `calls` records each method and its arguments.
 */
export function memoryPosFeed(options: { key?: string; stores?: { id: string; name: string }[] } = {}) {
  const key = options.key ?? "memory-pos-key";
  const state = {
    receipts: [] as PosReceipt[],
    stores: options.stores ?? [{ id: "store-1", name: "Bakeware Corner SS2" }],
    answer: null as null | { kind: "refused"; reason: string } | { kind: "failed"; reason: string },
    notifications: new Map<string, string>(),
    calls: [] as { method: string; args: unknown[] }[],
  };
  let ids = 0;
  const feedFor = (given: string): PosFeed => {
    const wrong = given !== key ? { kind: "refused" as const, reason: "Loyverse refused the key" } : null;
    const fail = () => wrong ?? state.answer;
    const record = (method: string, args: unknown[]) => state.calls.push({ method, args: structuredClone(args) });
    const copy = (list: PosReceipt[]): PosReceipts => ({ kind: "receipts", receipts: structuredClone(list) });
    return {
      provider: "loyverse",
      async stores() {
        record("stores", []);
        return fail() ?? { kind: "stores", stores: state.stores };
      },
      async receipts(query) {
        record("receipts", [query]);
        return fail() ?? copy(state.receipts.filter((r) => (!query.updatedSince || r.updatedAt >= query.updatedSince) && (!query.storeId || r.storeId === query.storeId)));
      },
      async receiptsByNumber(numbers) {
        record("receiptsByNumber", [numbers]);
        return fail() ?? copy(state.receipts.filter((r) => numbers.includes(r.receiptId)));
      },
      async addSaleNotification(url) {
        record("addSaleNotification", [url]);
        const failed = fail();
        if (failed) return { ok: false, reason: failed.reason };
        const id = `wh-${++ids}`;
        state.notifications.set(id, url);
        return { ok: true, id };
      },
      async removeSaleNotification(id) {
        record("removeSaleNotification", [id]);
        state.notifications.delete(id);
        return { ok: true };
      },
    };
  };
  return { key, state, feedFor };
}
