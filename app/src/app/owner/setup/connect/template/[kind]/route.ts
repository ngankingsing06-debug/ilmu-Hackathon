import { requireRole } from "../../../../../session";
import { shopSetup } from "../../../../../store";

/** A setup sheet to fill in (ticket real-shop/18, board 6 screen 33): a template, or the shop's items to count. */
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string }> }): Promise<Response> {
  await requireRole("owner");
  const { kind } = await params;
  if (kind !== "suppliers" && kind !== "items" && kind !== "stock") return new Response("Not found", { status: 404 });
  const setup = await shopSetup();
  if (!setup) return new Response("Not found", { status: 404 });
  const names = { suppliers: "suppliers.csv", items: "items-you-reorder.csv", stock: "opening-count.csv" } as const;
  return new Response(await setup.sheetTemplate(kind), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${names[kind]}"`,
      "cache-control": "private, no-store",
    },
  });
}
