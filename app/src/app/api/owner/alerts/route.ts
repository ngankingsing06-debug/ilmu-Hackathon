import { createHash } from "node:crypto";
import { demoStore, visitorId } from "../../../demo-store";
import { currentRole } from "../../../session";

export async function GET() {
  const [role, visitor] = await Promise.all([currentRole(), visitorId()]);
  if (role !== "owner" || !visitor) return new Response(null, { status: 401 });
  const store = await demoStore();
  const scope = createHash("sha256").update(visitor).digest("hex");
  return Response.json({ scope, alerts: await store.owner().workspace.alerts() }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
