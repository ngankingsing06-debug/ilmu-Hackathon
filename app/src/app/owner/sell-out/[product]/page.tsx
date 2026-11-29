import Link from "next/link";
import { Icon } from "../../../../ui/icons";
import { clock12, decision, percent, rm } from "../../../../ui/owner/format";
import { SellOutChart } from "../../../../ui/owner/sell-out-chart";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { dayLabel, thumb } from "../../../../ui/thumbs";
import { demoStore } from "../../../demo-store";
import { requireRole } from "../../../session";
import { OWNER_READY } from "../../tabs";

export const dynamic = "force-dynamic";

const plural = (n: number, product: string) => `${n} ${product.toLowerCase()}${n === 1 || /s$/.test(product) ? "" : "s"}`;

// Sell-out card (pic/04 screen 2): when it sold out, the real demand with its formula, what it cost.
export default async function SellOutPage({ params, searchParams }: { params: Promise<{ product: string }>; searchParams: Promise<{ date?: string | string[] }> }) {
  await requireRole("owner");
  const owner = (await demoStore()).owner();
  const product = decodeURIComponent((await params).product);
  const { date } = await searchParams;
  const day = typeof date === "string" ? date : (await owner.home()).today;
  const card = await owner.sellOut(product, day).catch(() => null);

  if (!card) {
    return (
      <main>
        <PageHeader title="No Sell-out" subtitle={day} back="/owner" />
        <div className="page">
          <p className="body-text">{product} did not sell out early that day.</p>
          <Link href="/owner" className="btn sm">
            Back to Today
          </Link>
        </div>
        <TabBar role="owner" active="/owner" ready={OWNER_READY} />
      </main>
    );
  }

  return (
    <main>
      <PageHeader title={`${card.product} sold out`} subtitle={`${dayLabel(card.date)} · ${clock12(card.soldOutAt)} · baked ${card.sold}`} back="/owner" />
      <div className="page">
        <section className="card">
          <h2 className="heading">Share of the day&apos;s sales</h2>
          <SellOutChart curve={card.curve} openMinute={card.openMinute} closeMinute={card.closeMinute} soldOutAt={card.soldOutAt} usualShare={card.usualShare} />
        </section>

        <section className="card black" aria-label="Estimated real demand">
          <p className="on-black-muted">Estimated real demand</p>
          <p style={{ marginTop: 6 }}>
            <span className="big" style={{ fontSize: 40 }}>
              ≈ {Math.round(card.demand)}
            </span>{" "}
            <span className="on-black-muted num">
              = {card.sold} ÷ {percent(card.usualShare)}
            </span>
          </p>
          <p className="heading" style={{ marginTop: 10 }}>
            ~{plural(card.missed, card.product)} missed ≈ {rm(card.missedValue)}
          </p>
          <p className="on-black-muted" style={{ marginTop: 6 }}>
            By {clock12(card.soldOutAt)} a usual {dayLabel(card.date).slice(0, 3)} has sold {percent(card.usualShare)} of its day. {card.sold} sold by then, so the whole day would
            have been about {Math.round(card.demand)}.
          </p>
        </section>

        {card.switchedTo && (
          <section className="card">
            <h2 className="heading with-icon">
              <Icon name="ret" size={18} />
              Customers switched to
            </h2>
            <div className="row-main">
              <span className="thumb sm" aria-hidden="true">
                {thumb(card.switchedTo.product)}
              </span>
              <span className="row-name">{card.switchedTo.product} after the Sell-out</span>
              <b className="num">{card.switchedTo.ratio}× usual</b>
            </div>
            <p className="caption">
              Seen on {card.switchedTo.days} of the last {card.switchedTo.sellOutDays} Sell-out days → likely substitution, so not all of the {plural(card.missed, card.product)} were lost.
            </p>
          </section>
        )}

        {card.tomorrow && (
          <section className="card white">
            <p className="body-text">
              Tomorrow ({dayLabel(card.tomorrow.date)}) the plan suggests <b>{card.tomorrow.planned}</b>. {decision(card.tomorrow.reason)}
            </p>
            <Link href="/owner/bake-plan" className="btn sm" style={{ marginTop: 12 }}>
              Tomorrow&apos;s bake plan <Icon name="right" />
            </Link>
          </section>
        )}
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
