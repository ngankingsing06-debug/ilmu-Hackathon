import { Text } from "../../../../ui/language";
import Link from "next/link";
import { Icon } from "../../../../ui/icons";
import { clock12, decision, percent, rm } from "../../../../ui/owner/format";
import { SellOutChart } from "../../../../ui/owner/sell-out-chart";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { dayLabel } from "../../../../ui/thumbs";
import { ProductPhoto } from "../../../../ui/product-photo";
import { demoStore } from "../../../demo-store";
import { requireRole } from "../../../session";
import { OWNER_READY } from "../../tabs";
import { currentLanguage } from "../../../language";
import { explain, localeTags, translate } from "../../../../ui/locale";

export const dynamic = "force-dynamic";

function productName(segment: string) {
  try { return decodeURIComponent(segment); }
  catch { return segment; }
}

// Sell-out card (pic/04 screen 2): when it sold out, the real demand with its formula, what it cost.
export default async function SellOutPage({ params, searchParams }: { params: Promise<{ product: string }>; searchParams: Promise<{ date?: string | string[] }> }) {
  await requireRole("owner");
  const [store, locale, route] = await Promise.all([demoStore(), currentLanguage(), params]);
  const owner = store.owner();
  const product = productName(route.product);
  const { date } = await searchParams;
  const day = typeof date === "string" ? date : (await owner.home()).today;
  const card = await owner.sellOut(product, day).catch(() => null);

  if (!card) {
    return (
      <main>
        <PageHeader title="No Sell-out" subtitle={day} back="/owner" />
        <div className="page">
          <p className="body-text"><Text values={{ product }}>{"{product} did not sell out early that day."}</Text></p>
          <Link href="/owner" className="btn sm">
            <Text>{"Back to Today"}</Text>
          </Link>
        </div>
        <TabBar role="owner" active="/owner" ready={OWNER_READY} />
      </main>
    );
  }

  return (
    <main>
      <PageHeader title={translate(locale, "{product} sold out", { product: card.product })} subtitle={`${dayLabel(card.date)} · ${clock12(card.soldOutAt)} · ${translate(locale, "{count} selling packs sold", { count: card.sold })}`} back="/owner" />
      <div className="page analysis-grid">
        <section className="card">
          <h2 className="heading"><Text>{"Share of the day's sales"}</Text></h2>
          <SellOutChart curve={card.curve} openMinute={card.openMinute} closeMinute={card.closeMinute} soldOutAt={card.soldOutAt} usualShare={card.usualShare} />
        </section>

        <div className="workspace-stack">
          <section className="card black" aria-label="Estimated real demand">
            <p className="on-black-muted"><Text>{"Estimated real demand"}</Text></p>
            <p style={{ marginTop: 6 }}>
              <span className="big" style={{ fontSize: 40 }}>
                ≈ {Math.round(card.demand)}
              </span>{" "}
              <span className="on-black-muted num">
                = {card.sold} ÷ {percent(card.usualShare)}
              </span>
            </p>
            <p className="heading" style={{ marginTop: 10 }}>
              <Text values={{ missed: card.missed, value: rm(card.missedValue) }}>{"About {missed} selling packs missed · {value} in potential sales"}</Text>
            </p>
            <details className="sellout-evidence">
              <summary><Text>View calculation</Text></summary>
              <p className="on-black-muted">
              <Text values={{ time: clock12(card.soldOutAt), weekday: new Intl.DateTimeFormat(localeTags[locale], { weekday: "long", timeZone: "UTC" }).format(new Date(card.date + "T00:00:00Z")), share: percent(card.usualShare), sold: card.sold, demand: Math.round(card.demand) }}>
                {"By {time} a usual {weekday} has sold {share} of its day. {sold} sold by then, so the whole day would have been about {demand}."}
              </Text>
              </p>
            </details>
          </section>

          {card.switchedTo && (
            <section className="card">
              <h2 className="heading with-icon">
                <Icon name="ret" size={18} />
                <Text>{"Customers switched to"}</Text>
              </h2>
              <div className="row-main">
                <span className="thumb sm" aria-hidden="true">
                  <ProductPhoto name={card.switchedTo.product} />
                </span>
                <span className="row-name"><Text values={{ product: card.switchedTo.product }}>{"{product} after the Sell-out"}</Text></span>
                <b className="num"><Text values={{ ratio: card.switchedTo.ratio }}>{"{ratio}× usual"}</Text></b>
              </div>
              <p className="caption">
                <Text values={{ days: card.switchedTo.days, total: card.switchedTo.sellOutDays }}>{"Substitution observed on {days} of {total} sell-out days."}</Text>
              </p>
            </section>
          )}

          {card.tomorrow && (
            <section className="card white">
              <p className="body-text">
                <Text values={{ date: dayLabel(card.tomorrow.date), planned: card.tomorrow.planned }}>{"Tomorrow ({date}) the plan suggests {planned}."}</Text> {explain(locale, decision(card.tomorrow.reason))}
              </p>
              <Link href="/owner/replenishment" className="btn sm" style={{ marginTop: 12 }}>
                <Text>{"Tomorrow's replenishment plan"}</Text> <Icon name="right" />
              </Link>
            </section>
          )}
        </div>
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
