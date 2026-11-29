import Link from "next/link";
import { Icon } from "../../ui/icons";
import { amount, clock12, rm, rmWhole } from "../../ui/owner/format";
import { PosUpload } from "../../ui/owner/pos-upload";
import { TabBar } from "../../ui/tabbar";
import { dayLabel, shortDay, thumb } from "../../ui/thumbs";
import { demoStore } from "../demo-store";
import { requireRole } from "../session";
import { PlayMorning } from "../../ui/owner/play-morning";
import { chooseRole } from "../actions";
import { importPos, importSamplePos, playMorning } from "./actions";
import { OWNER_READY } from "./tabs";

export const dynamic = "force-dynamic";

const times = (n: number) => `${n} time${n === 1 ? "" : "s"}`;

// Owner Today (pic/04 screen 1): exceptions first (returns, today's checks, Staff changes), then the
// POS card, Sell-outs and numbers; the evening card closes once every message is sent or skipped.
export default async function OwnerTodayPage({ searchParams }: { searchParams: Promise<{ upload?: string | string[] }> }) {
  await requireRole("owner");
  const t = await (await demoStore()).owner().today();
  const { checks } = t;
  // "Upload that day" (handoff 12): only a day the list offered is named on the upload card.
  const upload = (await searchParams).upload;
  const forDay = typeof upload === "string" && t.missingSalesDays.includes(upload) ? dayLabel(upload) : null;

  return (
    <main>
      <header className="header">
        <div className="header-text">
          <h1 className="title">Today</h1>
          <p className="caption one-line">
            {dayLabel(t.today)} · {t.bakeryName}
          </p>
        </div>
        <div className="right">
          {t.posSynced ? (
            <span className="chip">
              <Icon name="check" size={14} stroke={2.6} /> POS synced
            </span>
          ) : (
            <a href="#pos" className="chip solid">
              POS not synced
            </a>
          )}
        </div>
      </header>
      <div className="page">
        {checks.deliveries === 0 && t.returnsToSend.length === 0 && t.returnedOnDelivery.length === 0 && (
          <PlayMorning play={playMorning} staffEntry={chooseRole.bind(null, "staff")} />
        )}
        {t.returnsToSend.map((r) => (
          <section key={r.id} className="card spoiled" aria-label={`Return to send: ${r.ingredient}`}>
            <div className="card-head">
              <h2 className="heading with-icon red-ink">
                <Icon name="ret" size={18} />
                Return to send
              </h2>
              {r.value !== null && <b className="red-ink num money">{rm(r.value)}</b>}
            </div>
            <p className="body-text muted" style={{ marginTop: 6 }}>
              {r.supplier} · {r.ingredient} × {amount(r.quantity, r.unit)} · window ends <b className="ink">{r.windowEnds}</b>
            </p>
            <Link href="/owner/messages" className="btn danger sm" style={{ marginTop: 12 }}>
              Review return
            </Link>
          </section>
        ))}
        {t.returnedOnDelivery.length > 0 && (
          <section className="card">
            <h2 className="heading with-icon">
              <Icon name="truck" size={18} />
              Returned on delivery
            </h2>
            <ul className="list">
              {t.returnedOnDelivery.map((r, i) => (
                <li key={i} className="row-item">
                  <div className="row-main">
                    <span className="row-name">
                      {r.ingredient} × {amount(r.quantity, r.unit)}
                      <span className="caption" style={{ display: "block" }}>
                        {r.supplier} · handed back to the driver, nothing to claim
                      </span>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card">
          <h2 className="heading with-icon">
            <Icon name="check" size={18} />
            Today&apos;s checks
          </h2>
          <p className="body-text muted" style={{ marginTop: 6 }}>
            {checks.deliveries === 0 ? (
              <>No delivery checked yet · {checks.expected} expected today.</>
            ) : (
              <>
                {checks.deliveries} of {checks.expected} deliveries ·{" "}
                <b className="ink">
                  {checks.byHand} of {checks.items} items checked by hand
                </b>{" "}
                · staff overruled the AI <b className="ink">{times(checks.overruled)}</b>
              </>
            )}
          </p>
          {checks.deliveries > 0 && checks.byHand < checks.items && (
            <p className="caption" style={{ marginTop: 6 }}>
              {checks.items - checks.byHand} items went into stock without anyone confirming them: check them.
            </p>
          )}
        </section>

        {t.staffChanges.length > 0 && (
          <section className="card" aria-labelledby="staff-changes">
            <h2 className="heading with-icon" id="staff-changes">
              <Icon name="bread" size={18} />
              Staff changes
            </h2>
            <ul className="list">
              {t.staffChanges.map((c) => (
                <li key={c.product} className="row-item">
                  <div className="row-main">
                    <span className="thumb sm" aria-hidden="true">
                      {thumb(c.product)}
                    </span>
                    <span className="row-name">
                      {c.product}
                      <span className="caption" style={{ display: "block" }}>
                        {c.reason ?? "No reason given"}
                        {c.by ? ` · ${c.by}` : ""}
                      </span>
                    </span>
                    <s className="strike num" aria-label={`planned ${c.planned}`}>
                      {c.planned}
                    </s>
                    <b className="num" aria-label={`baked ${c.actual}`}>
                      {c.actual}
                    </b>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card" id="pos" aria-labelledby="pos-title">
          <h2 className="heading with-icon" id="pos-title">
            <Icon name={t.posSynced ? "check" : "info"} size={18} />
            {t.posSynced ? "Today’s sales are in" : "Today’s sales are not in yet"}
          </h2>
          {!t.posSynced && (
            <p className="body-text" style={{ margin: "6px 0 0" }}>
              The POS has no live link. Export today&apos;s receipts as CSV and upload them: sales, Sell-outs and tomorrow&apos;s plan use them.
            </p>
          )}
          <PosUpload synced={t.posSynced} last={t.posImport} format={t.posFormat} forDay={forDay} importPos={importPos} importSample={importSamplePos} />
          {t.missingSalesDays.length > 0 && (
            <div className="pos-result" aria-label="Days without sales" style={{ marginTop: 8 }}>
              <p className="body-text">
                <b className="ink">
                  No sales in for {t.missingSalesDays.length} day{t.missingSalesDays.length === 1 ? "" : "s"} this week.
                </b>{" "}
                Tomorrow&apos;s plan leaves {t.missingSalesDays.length === 1 ? "it" : "them"} out.
              </p>
              <ul className="list">
                {t.missingSalesDays.map((day) => (
                  <li key={day} className="missing-day">
                    <span>{dayLabel(day)}</span>
                    <Link href={`/owner?upload=${day}#pos`} className="btn quiet text-btn" aria-label={`Upload ${dayLabel(day)}`}>
                      Upload that day
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="sellouts">
          <h2 className="heading with-icon" id="sellouts">
            <Icon name="clock" size={18} />
            {t.sellOuts.scope === "today" ? "Sold out early" : "Sold out early · last 7 days"}
          </h2>
          {t.sellOuts.scope === "recent" && (
            <p className="caption" style={{ marginTop: 2 }}>
              {t.posSynced ? "Nothing sold out early today." : "Today is not known until the sales are in."}
            </p>
          )}
          {t.sellOuts.items.length === 0 ? (
            <p className="caption" style={{ marginTop: 6 }}>
              No early Sell-outs this week.
            </p>
          ) : (
            <ul className="list deliveries">
              {t.sellOuts.items.map((s) => (
                <li key={`${s.date}-${s.product}`} className="row-item">
                  <Link href={`/owner/sell-out/${encodeURIComponent(s.product)}?date=${s.date}`} className="row-main">
                    <span className="thumb sm" aria-hidden="true">
                      {thumb(s.product)}
                    </span>
                    <span className="row-name">
                      {s.product}{" "}
                      <span className="num">
                        {s.sold}/{s.sold}
                      </span>
                      {t.sellOuts.scope === "recent" && (
                        <span className="caption" style={{ display: "block" }}>
                          {dayLabel(s.date)}
                        </span>
                      )}
                    </span>
                    <span className="chip solid num">{clock12(s.soldOutAt)}</span>
                    <Icon name="right" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid2">
          <section className="card">
            <p className="caption">Sales</p>
            <p className="big stat num">{t.sales ? rmWhole(t.sales.revenue) : "—"}</p>
            <p className="caption">
              {!t.sales ? "waiting for the POS" : t.sales.baked === null ? `${t.sales.units} sold` : `${t.sales.units} of ${t.sales.baked} sold`}
            </p>
          </section>
          <section className="card">
            <p className="caption">Waste today</p>
            <p className="big stat num">{rmWhole(t.waste.value)}</p>
            <p className="caption">
              {t.waste.unsold === null ? "" : `${t.waste.unsold} unsold · `}
              {t.waste.lines === 0 ? "nothing thrown away" : `${t.waste.lines} ingredient${t.waste.lines === 1 ? "" : "s"} thrown away`}
            </p>
          </section>
        </div>

        {t.evening.done ? (
          <section className="card black" aria-labelledby="evening-done">
            <div className="card-head">
              <h2 className="heading with-icon" id="evening-done">
                <Icon name="check" size={18} />
                {t.evening.skipped > 0 ? "Messages done" : "All sent"} · tomorrow is set
              </h2>
            </div>
            <p className="on-black-muted" style={{ marginTop: 4 }}>
              {shortDay(t.tomorrow)} · {t.evening.sent} message{t.evening.sent === 1 ? "" : "s"} sent
              {t.evening.skipped > 0 ? ` · ${t.evening.skipped} skipped, still in Messages` : ""}
            </p>
            <Link href="/owner/orders" className="btn inverse sm" style={{ marginTop: 14 }}>
              Track orders &amp; returns <Icon name="right" />
            </Link>
          </section>
        ) : (
          <section className="card black">
            <div className="card-head">
              <h2 className="heading">Tomorrow is ready</h2>
              <span className="chip">{t.evening.sent + t.evening.skipped > 0 ? "sending" : "~3 min"}</span>
            </div>
            <p className="on-black-muted" style={{ marginTop: 4 }}>
              {shortDay(t.tomorrow)} · bake plan · what to buy · messages
              {t.evening.sent > 0 ? ` · ${t.evening.sent} sent so far` : t.posSynced ? "" : " · better once today's sales are in"}
            </p>
            <Link href={t.evening.sent + t.evening.skipped > 0 ? "/owner/messages" : "/owner/bake-plan"} className="btn inverse sm" style={{ marginTop: 14 }}>
              {t.evening.sent + t.evening.skipped > 0 ? "Finish sending" : "Review & send"} <Icon name="right" />
            </Link>
          </section>
        )}
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
