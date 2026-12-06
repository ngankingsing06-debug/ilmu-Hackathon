import { notFound } from "next/navigation";
import { FestivalStockList } from "../../../../../ui/owner/festival-cards";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { translate } from "../../../../../ui/locale";
import { appStore } from "../../../../store";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { setSeasonBuy } from "../../../actions";
import "../../../ready/ready.css";
import { OWNER_READY } from "../../../tabs";

export const dynamic = "force-dynamic";

function festivalName(segment: string) {
  try { return decodeURIComponent(segment); }
  catch { return segment; }
}

// "CNY: what to stock" (ticket real-shop/16), reached from the Buy list's festival card: every stocked item's
// order for the festival, with one plain line each; the season buy opens from here too.
export default async function FestivalStockPage({ params }: { params: Promise<{ festival: string }> }) {
  await requireRole("owner");
  const [store, locale, route] = await Promise.all([appStore(), currentLanguage(), params]);
  const name = festivalName(route.festival);
  if (!name.trim() || name.length > 40) notFound();
  const stock = await store.owner().festivalStock(name);
  if (!stock) notFound();
  return (
    <main className="owner-planning">
      <PageHeader title={translate(locale, "{festival}: what to stock", { festival: stock.festival })} back="/owner/buy" />
      <div className="page">
        <FestivalStockList stock={stock} locale={locale} setSeasonBuy={setSeasonBuy} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
