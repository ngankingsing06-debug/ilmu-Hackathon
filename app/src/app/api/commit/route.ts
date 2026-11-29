import { confirmBakePlan, throwAway } from "../../staff/actions";
import { receiveAct } from "../../staff/receive/actions";

/**
 * The Undo window's last chance (ui/use-undoable): when a page is going away (reload, typed address,
 * closed tab, phone switching apps) the waiting commit arrives here as a `navigator.sendBeacon`,
 * which the browser finishes even after the page is gone. It runs the same Server Actions, so the
 * role check and every screen rule are the same as a normal commit.
 */
/** "null" or a malformed Origin is another site, not a server error (r7 nit 1). */
function sameSite(origin: string, host: string | null): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  // Same site only: the cookies are SameSite=Lax, and this refuses another site's form as well.
  const origin = request.headers.get("origin");
  if (origin && !sameSite(origin, request.headers.get("host"))) return new Response(null, { status: 403 });

  // A beacon carries one small decision; anything big is not from this app (review r3 nit 2).
  const MAX_BODY = 16_384;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response(null, { status: 413 });
  let body: unknown;
  try {
    // Read at most MAX_BODY bytes even when no length was sent (chunked): stop as soon as it is over.
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
    body = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    return new Response(null, { status: 400 });
  }
  const b = (body ?? {}) as { kind?: unknown; changes?: unknown; input?: unknown; key?: unknown; op?: unknown };

  try {
    let error: string | null;
    switch (b.kind) {
      case "bakePlan":
        error = await confirmBakePlan((b.changes ?? {}) as Parameters<typeof confirmBakePlan>[0]);
        break;
      case "throwAway":
        error = await throwAway((b.input ?? {}) as Parameters<typeof throwAway>[0]);
        break;
      case "receive": {
        const op = b.op as { kind?: unknown } | null;
        // A beacon only ever carries an Undo-window decision.
        if (op?.kind !== "decide") return new Response(null, { status: 400 });
        const result = await receiveAct(typeof b.key === "string" ? b.key : "", op as Parameters<typeof receiveAct>[1]);
        error = result.ok ? null : result.error;
        break;
      }
      default:
        return new Response(null, { status: 400 });
    }
    return Response.json({ error }, { status: error ? 422 : 200 });
  } catch {
    // requireRole redirects anyone without the Staff role; a beacon cannot follow a redirect.
    return new Response(null, { status: 403 });
  }
}
