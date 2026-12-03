import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError, asApiError, command, exportReport, read, sessionFor, type Ctx, type Role } from "../../../../../retail/server/api";
import { signInPage } from "../../../../../retail/server/sign-in-page";
import { resetShop, ShopsBusy, warmUp, withShop } from "../../../../../retail/server/stores";
import { sign, unsign } from "../../../../signed";

/**
 * The Stockvia retail API (app/docs/retail-api.md) at /api/retail/v1, on the demo shop.
 *
 *   GET  /session                the signed-in workspace, sections and actions, CSRF token
 *   GET  /sign-in                the demo sign-in page (Owner or Staff); POST signs in
 *   GET  /read/<resource>        a projection (src/retail/contracts.ts `reads`)
 *   POST /commands/<command>     a change (X-CSRF-Token and Idempotency-Key required)
 *   GET  /exports/report         a report as CSV
 *
 * Each visitor gets their own copy of the demo shop (stores.ts), named by a signed cookie.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const COOKIE = "sv-session";
const COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12, secure: process.env.NODE_ENV === "production" } as const;
const NO_STORE = { "Cache-Control": "no-store", Vary: "Cookie, Accept-Language" };

// Seed the demo shop and work out its slow analyses once, for every visitor's copy to start with.
warmUp(async (shop) => {
  for (const role of ["owner", "staff"] as const) {
    const ctx: Ctx = { shop, role, visitor: "template" };
    const resources = role === "owner" ? ["dashboard", "inventory", "products", "purchasePlans", "replenishment", "risks", "forecast", "basket", "tradingSignals"] : ["inventory", "products", "batches"];
    for (const resource of resources) await read(ctx, resource, new URLSearchParams());
  }
});

/** A relative redirect: the browser stays on the host it used (localhost and 127.0.0.1 keep separate cookies). */
const see = (path: string) => new NextResponse(null, { status: 303, headers: { Location: path, ...NO_STORE } });

function fail(error: ApiError) {
  return NextResponse.json({ error: { code: error.code, message: error.message, ...(Object.keys(error.fields).length ? { fields: error.fields } : {}) } }, { status: error.status, headers: NO_STORE });
}

async function who(): Promise<{ visitor: string; role: Role } | null> {
  const value = unsign((await cookies()).get(COOKIE)?.value);
  const [visitor, role] = value?.split(":") ?? [];
  return visitor && (role === "owner" || role === "staff") ? { visitor, role } : null;
}

/** The CSRF token is bound to the visitor and role: a signed value only this server can make. */
const csrfFor = (visitor: string, role: Role) => sign(`csrf:${visitor}:${role}`);
const validCsrf = (token: string | null, visitor: string, role: Role) => unsign(token ?? undefined) === `csrf:${visitor}:${role}`;

/** Idempotency: the same key with the same command and body answers with the first result. */
const holder = globalThis as typeof globalThis & { stockviaReplies?: Map<string, { fingerprint: string; status: number; body: unknown }> };
const replies = (holder.stockviaReplies ??= new Map());

async function inShop<T>(work: (ctx: Ctx) => Promise<T>): Promise<T | ApiError> {
  const me = await who();
  if (!me) return new ApiError(401, "UNAUTHENTICATED", "Sign in to open the demo shop.");
  const result = await withShop(me.visitor, (shop) => work({ shop, role: me.role, visitor: me.visitor }));
  return result === null ? new ApiError(401, "UNAUTHENTICATED", "This demo visit has ended. Sign in again to start a fresh demo shop.") : result;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const [kind, name] = (await params).path;
  const query = request.nextUrl.searchParams;
  try {
    if (kind === "sign-in") return new NextResponse(signInPage({ busy: query.has("busy") }), { headers: { "Content-Type": "text/html; charset=utf-8", ...NO_STORE } });
    if (kind === "session") {
      const result = await inShop(async (ctx) => sessionFor(ctx, csrfFor(ctx.visitor, ctx.role)));
      return result instanceof ApiError ? fail(result) : NextResponse.json(result, { headers: NO_STORE });
    }
    if (kind === "read" && name) {
      const result = await inShop((ctx) => read(ctx, name, query));
      return result instanceof ApiError ? fail(result) : NextResponse.json(result, { headers: NO_STORE });
    }
    if (kind === "exports" && name === "report") {
      const result = await inShop((ctx) => exportReport(ctx, query));
      if (result instanceof ApiError) return fail(result);
      const file = `${query.get("kind") ?? "report"}-${query.get("from") ?? "start"}-${query.get("to") ?? "today"}.csv`.replace(/[^\w.-]/g, "");
      return new NextResponse(result, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}"`, ...NO_STORE } });
    }
    return fail(new ApiError(404, "NOT_FOUND", "This resource is unavailable on the connected service."));
  } catch (e) {
    if (e instanceof ShopsBusy) return fail(new ApiError(503, "BUSY", e.message));
    const error = asApiError(e);
    if (error.status >= 500) console.error("retail API read failed", kind, name, e);
    return fail(error);
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const [kind, name] = (await params).path;
  const jar = await cookies();
  try {
    if (kind === "sign-in") {
      // The demo has no passwords: choosing a role opens a fresh demo shop for this browser.
      const form = await request.formData();
      const role = form.get("role") === "staff" ? "staff" : "owner";
      const me = await who();
      const visitor = me?.visitor ?? randomUUID();
      if (form.get("reset") === "1") await resetShop(visitor);
      try {
        await withShop(visitor, async () => undefined, true);
      } catch (e) {
        if (e instanceof ShopsBusy) return see("/api/retail/v1/sign-in?busy=1");
        throw e;
      }
      jar.set(COOKIE, sign(`${visitor}:${role}`), COOKIE_OPTIONS);
      return see("/");
    }
    if (kind === "uploads") return fail(new ApiError(501, "NOT_AVAILABLE", "Photo upload is not available on the connected service yet."));
    if (kind !== "commands" || !name) return fail(new ApiError(404, "NOT_FOUND", "This operation is unavailable."));

    const me = await who();
    if (!me) return fail(new ApiError(401, "UNAUTHENTICATED", "Sign in to open the demo shop."));
    if (!validCsrf(request.headers.get("x-csrf-token"), me.visitor, me.role)) return fail(new ApiError(403, "CSRF", "This page is out of date. Reload it and try again."));
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return fail(new ApiError(422, "INVALID_BODY", "The request could not be read."));

    if (name === "signOut") {
      jar.delete(COOKIE);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }

    const key = request.headers.get("idempotency-key");
    const fingerprint = JSON.stringify([name, body]);
    const replyKey = key ? `${me.visitor}:${me.role}:${key}` : undefined;
    const earlier = replyKey ? replies.get(replyKey) : undefined;
    if (earlier) {
      if (earlier.fingerprint !== fingerprint) return fail(new ApiError(409, "IDEMPOTENCY_CONFLICT", "This request key was already used for a different change."));
      return NextResponse.json(earlier.body, { status: earlier.status, headers: NO_STORE });
    }
    const result = await inShop((ctx) => command(ctx, name, body as Record<string, unknown>));
    if (result instanceof ApiError) return fail(result);
    if (replyKey) {
      if (replies.size > 5000) replies.delete(replies.keys().next().value!);
      replies.set(replyKey, { fingerprint, status: 200, body: result });
    }
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (e) {
    if (e instanceof ShopsBusy) return fail(new ApiError(503, "BUSY", e.message));
    const error = asApiError(e);
    if (error.status >= 500) console.error("retail API command failed", kind, name, e);
    return fail(error);
  }
}
