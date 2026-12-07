import { createHash } from "node:crypto";
import { visitorId } from "../../../demo-store";
import { appMode } from "../../../mode";
import { currentRole, sessionActor } from "../../../session";
import { appStore } from "../../../store";

/**
 * Who the alerts are for, as an opaque key the bell keeps its read marks under: the signed-in Owner in
 * the real shop, the visitor's sandbox in the demo. Null for anyone who is not the Owner.
 */
async function scopeOf(): Promise<string | null> {
  if ((await currentRole()) !== "owner") return null;
  const who = appMode(process.env) === "shop" ? `owner:${(await sessionActor())?.userId ?? ""}` : await visitorId();
  return who && who !== "owner:" ? createHash("sha256").update(who).digest("hex") : null;
}

export async function GET() {
  const scope = await scopeOf();
  if (!scope) return new Response(null, { status: 401 });
  const store = await appStore();
  // The bell carries what needs the Owner, one line per kind (review r2 nit); the Actions page lists them all.
  return Response.json({ scope, alerts: await store.owner().workspace.bell() }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
