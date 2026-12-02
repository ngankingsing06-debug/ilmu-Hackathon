import { commandResultSchema, draftMessageSchema, reads, sessionSchema, type Command, type CommandResult, type Commands, type ReadQuery, type ReadResult, type Resource, type RetailSession } from "./contracts";
import { z } from "zod";

export class RetailApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}) {
    super(message);
    this.name = "RetailApiError";
  }
}

export interface RetailService {
  signInUrl: string;
  reportExportUrl(query: { kind: string; from?: string; to?: string }): string;
  session(signal?: AbortSignal): Promise<RetailSession>;
  read<R extends Resource>(resource: R, query?: ReadQuery, signal?: AbortSignal): Promise<ReadResult<R>>;
  submit<C extends Command>(action: C, input: Commands[C], request: { csrfToken: string; key: string }): Promise<CommandResult<C>>;
  uploadProductPhoto(product: { id: string; version: string }, file: File, context: { csrfToken: string; key: string }, signal: AbortSignal): Promise<string>;
}

const failureText: Record<number, string> = {
  401: "Your session has expired. Sign in to continue.",
  403: "Your account does not have access to this operation.",
  404: "This resource is unavailable. It may have been removed or its API is not connected.",
  409: "The record changed or this request conflicts with a previous operation. Refresh and review it.",
  412: "The record has changed. Refresh it before trying again.",
  422: "Check the values and try again.",
  429: "Too many requests. Wait a moment and try again.",
  501: "This operation is not available on the connected service yet.",
  503: "The retail service is unavailable right now.",
};

export function createRetailService(basePath = "/api/retail/v1", send: typeof fetch = fetch, language?: () => string): RetailService {
  const base = basePath.replace(/\/$/, "");
  if (!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(base)) throw new Error("RETAIL_API_BASE_PATH must be a same-origin path.");

  async function request(path: string, init: RequestInit = {}) {
    const timeout = AbortSignal.timeout(init.method === "POST" ? 30000 : 15000);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await send(base + path, { ...init, signal, cache: "no-store", credentials: "same-origin", redirect: "error",
        headers: { Accept: "application/json", ...(language ? { "Accept-Language": language() } : {}), ...init.headers } });
    } catch (error) {
      if (init.signal?.aborted) throw error;
      throw new RetailApiError(0, "NETWORK", "Could not reach the retail service. Check the connection and try again.");
    }
    const isJson = response.headers.get("content-type")?.includes("json");
    const payload: unknown = isJson ? await response.json().catch(() => null) : null;
    if (!response.ok) {
      const body = payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object" ? payload.error : {};
      const code = "code" in body && typeof body.code === "string" ? body.code : `HTTP_${response.status}`;
      const message = response.status >= 500 ? undefined : "message" in body && typeof body.message === "string" ? body.message : undefined;
      const fields = "fields" in body && body.fields && typeof body.fields === "object"
        ? Object.fromEntries(Object.entries(body.fields).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
        : {};
      throw new RetailApiError(response.status, code, message ?? failureText[response.status] ?? "The retail service could not complete this request.", fields);
    }
    return payload;
  }

  function parse<T>(value: { success: true; data: T } | { success: false }): T {
    if (!value.success) throw new RetailApiError(502, "INVALID_RESPONSE", "The retail service returned an unsupported response. Contact your administrator if this continues.");
    return value.data;
  }

  return {
    signInUrl: `${base}/sign-in`,
    reportExportUrl({ kind, from, to }) {
      const params = new URLSearchParams({ kind });
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      return `${base}/exports/report?${params}`;
    },
    async session(signal) {
      return parse(sessionSchema.safeParse(await request("/session", { signal })));
    },
    async read<R extends Resource>(resource: R, query: ReadQuery = {}, signal?: AbortSignal) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) if (value !== "" && value !== undefined) params.set(key, String(value));
      const suffix = params.size ? `?${params}` : "";
      const payload = await request(`/read/${resource}${suffix}`, { signal });
      return parse<unknown>(reads[resource].safeParse(payload)) as ReadResult<R>;
    },
    async uploadProductPhoto(product, file, context, signal) {
      const body = new FormData();
      body.set("id", product.id);
      body.set("version", product.version);
      body.set("image", file);
      const headers = { "X-CSRF-Token": context.csrfToken, "Idempotency-Key": context.key };
      const reply = await request("/uploads/product-photo", { method: "POST", body, headers, signal });
      return parse(z.object({ url: z.url({ protocol: /^https$/ }) }).safeParse(reply)).url;
    },
    async submit<C extends Command>(action: C, input: Commands[C], context: { csrfToken: string; key: string }) {
      const headers: Record<string, string> = { "Content-Type": "application/json", "X-CSRF-Token": context.csrfToken, "Idempotency-Key": context.key };
      const payload = await request(`/commands/${action}`, { method: "POST", headers, body: JSON.stringify(input) });
      if (action === "draftMessage") return parse(draftMessageSchema.safeParse(payload)) as CommandResult<C>;
      const saved = parse(commandResultSchema.safeParse(payload));
      if ((action === "completeSale" || action === "draftOrderFromQuote") && !saved.id) {
        throw new RetailApiError(502, "INVALID_RESPONSE", "The service did not return the saved record ID. Check the register before retrying.");
      }
      return saved as CommandResult<C>;
    },
  };
}
