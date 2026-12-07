import { requireRole } from "../../../session";
import { shopWaste } from "../../../store";

/** The ESG summary (design 51; ticket real-shop/20): by month, and each donation with its food bank and date. */
export async function GET(): Promise<Response> {
  await requireRole("owner");
  const waste = await shopWaste();
  if (!waste) return new Response("Not found", { status: 404 });
  return new Response(await waste.esgCsv(), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="less-waste-esg.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
