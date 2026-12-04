import Link from "next/link";
import { Text } from "../../ui/language";
import { Icon } from "../../ui/icons";
import { amount, clock12, rm, rmWhole } from "../../ui/owner/format";
import { PosUpload } from "../../ui/owner/pos-upload";
import { TabBar } from "../../ui/tabbar";
import { dayLabel, shortDay } from "../../ui/thumbs";
import { ProductLabel, ProductPhoto } from "../../ui/product-photo";
import { demoStore } from "../demo-store";
import { requireRole } from "../session";
import { PlayMorning } from "../../ui/owner/play-morning";
import { chooseRole } from "../actions";
import { importPos, importSamplePos, playMorning } from "./actions";
import { OWNER_READY } from "./tabs";
import { currentLanguage } from "../language";
import { localeTags, translate } from "../../ui/locale";

export const dynamic = "force-dynamic";

// Owner Today (pic/04 screen 1): exceptions first (returns, today's checks, Staff changes), then the
// POS card, Sell-outs and numbers; the evening card closes once every message is sent or skipped.
export default async function OwnerTodayPage({ searchParams }: { searchParams: Promise<{ upload?: string | string[]; only?: string | string[] }> }) {
  await requireRole("owner");
  const [store, locale] = await Promise.all([demoStore(), currentLanguage()]);
  const owner = store.owner();
  const [t, summary] = await Promise.all([owner.today(), owner.workspace.overview()]);
  const tr = (key: string, params?: Record<string, string | number>) => translate(locale, key, params);
  const weekday = new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", timeZone: "UTC" });
  const maxUnits = Math.max(1, ...summary.week.map(({ units }) => units ?? 0));
  const { checks } = t;
  // "Upload that day" (handoff 12): only a day the list offered is named on the upload card.
  const { upload, only } = await searchParams;
  const forDay = typeof upload === "string" && t.missingSalesDays.includes(upload) ? dayLabel(upload) : null;

  return (
    <main>
      <header className="header">
        <div className="header-text">
          <h1 className="title"><Text>{"Today"}</Text></h1>
          <p className="caption one-line">
            {dayLabel(t.today, locale)} · {t.bakeryName}
          </p>
        </div>
        <div className="right">
          {t.posSynced ? (
            <span className="chip">
              <Icon name="check" size={14} stroke={2.6} /> <Text>{"POS synced"}</Text>
            </span>
          ) : (
            <a href="#pos" className="chip solid">
              <Text>{"POS not synced"}</Text>
            </a>
          )}
        </div>
      </header>
      <div className="page owner-overview">
        {only === "staff" && (
          <p className="card amber caption" role="status">
            <Text>{"That page is Staff's (receiving, shelf check). You are signed in as the Owner: switch to Staff on the entry screen to see it."}</Text>
          </p>
        )}
        <div className="grid2 overview-metrics">
          <section className="card">
            <p className="caption"><Text>{"Sales today"}</Text></p>
            <p className="big stat num">{t.sales ? rmWhole(t.sales.revenue) : "—"}</p>
            <p className="caption">
              {!t.sales ? tr("Waiting for the POS") : tr("{count} selling packs sold", { count: t.sales.units })}
            </p>
          </section>
          <section className="card">
            <p className="caption"><Text>{"Waste today"}</Text></p>
            <p className="big stat num">{rmWhole(t.waste.value)}</p>
            <p className="caption">
              {t.waste.lines === 0 ? tr("Nothing thrown away") : tr(t.waste.lines === 1 ? "{count} product thrown away" : "{count} products thrown away", { count: t.waste.lines })}
            </p>
          </section>
          <Link className="card metric-link" href="/owner/workspace?view=actions">
            <p className="caption"><Text>Products to review</Text></p>
            <p className="big stat num">{summary.stockRisks}</p>
            <p className="caption"><Text>Low stock or expiry risk</Text> <Icon name="right" size={14} /></p>
          </Link>
          <Link className="card metric-link" href="/owner/orders">
            <p className="caption"><Text>Open purchase orders</Text></p>
            <p className="big stat num">{summary.inbound}</p>
            <p className="caption"><Text>Confirmed or sent</Text> <Icon name="right" size={14} /></p>
          </Link>
        </div>

        <div className="overview-columns">
          <div className="workspace-stack">
            <section className="card trend-panel" aria-labelledby="sales-trend">
              <div className="card-head">
                <div><h2 className="heading" id="sales-trend"><Text>Sales trend</Text></h2>
                  <p className="caption"><Text>Selling packs · last 7 days</Text></p></div>
                <Link href="/owner/workspace?view=reports#signals" className="text-link"><Text>Sales intelligence</Text> <Icon name="right" size={14} /></Link>
              </div>
              <ol className="week-sales">
                {summary.week.map(({ date, units }) => (
                  <li key={date} title={date}>
                    <span className="num" aria-label={units === null ? tr("No POS import") : undefined}>{units ?? "–"}</span>
                    <span className="week-track" aria-hidden="true"><span style={{ height: `${units === null ? 0 : units / maxUnits * 100}%` }} /></span>
                    <span>{weekday.format(new Date(`${date}T00:00:00Z`))}</span>
                  </li>
                ))}
              </ol>
              <p className="caption"><Text>Missing POS days are shown as gaps.</Text></p>
              {summary.bestSellers.length > 0 && <div className="best-sellers">
                <h3 className="heading"><Text>Best sellers · last 7 days</Text></h3>
                <ol className="list">{summary.bestSellers.map(({ product, units }) => (
                  <li key={product}><ProductLabel name={product} /><b className="num">{units}</b></li>
                ))}</ol>
              </div>}
            </section>
            <section className="card" id="pos" aria-labelledby="pos-title">
              <h2 className="heading with-icon" id="pos-title">
                <Icon name={t.posSynced ? "check" : "info"} size={18} />
                <Text>{t.posSynced ? "Today’s sales are in" : "Today’s sales are not in yet"}</Text>
              </h2>
              {!t.posSynced && (
                <p className="body-text" style={{ margin: "6px 0 0" }}>
                  <Text>{"The POS has no live link. Export today's receipts as CSV and upload them: sales and replenishment use them. New receipts after the opening count also post stock movements."}</Text>
                </p>
              )}
              <PosUpload synced={t.posSynced} last={t.posImport} format={t.posFormat} forDay={forDay} importPos={importPos} importSample={importSamplePos} />
              {t.missingSalesDays.length > 0 && (
                <div className="pos-result" aria-label="Days without sales" style={{ marginTop: 8 }}>
                  <p className="body-text">
                    {tr(t.missingSalesDays.length === 1 ? "No sales in for {count} day this week. Tomorrow’s plan leaves it out." : "No sales in for {count} days this week. Tomorrow’s plan leaves them out.", { count: t.missingSalesDays.length })}
                  </p>
                  <ul className="list">
                    {t.missingSalesDays.map((day) => (
                      <li key={day} className="missing-day">
                        <span>{dayLabel(day)}</span>
                        <Link href={`/owner?upload=${day}#pos`} className="btn quiet text-btn" aria-label={`Upload ${dayLabel(day)}`}>
                          <Text>{"Upload that day"}</Text>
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
                <Text>{t.sellOuts.scope === "today" ? "Sold out early" : "Sold out early · last 7 days"}</Text>
              </h2>
              {t.sellOuts.scope === "recent" && (
                <p className="caption" style={{ marginTop: 2 }}>
                  <Text>{t.posSynced ? "No early sell-out was detected in today’s records." : "Today is not known until the sales are in."}</Text>
                </p>
              )}
              {t.sellOuts.items.length === 0 ? (
                <p className="caption" style={{ marginTop: 6 }}>
                  <Text>{"No early Sell-outs this week."}</Text>
                </p>
              ) : (
                <ul className="list deliveries">
                  {t.sellOuts.items.map((s) => (
                    <li key={`${s.date}-${s.product}`} className="row-item">
                      <Link href={`/owner/sell-out/${encodeURIComponent(s.product)}?date=${s.date}`} className="row-main">
                        <span className="thumb sm" aria-hidden="true">
                          <ProductPhoto name={s.product} />
                        </span>
                        <span className="row-name">
                          {s.product}{" "}
                          <span className="num">
                            {tr("{count} sold", { count: s.sold })}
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

          </div>
          <div className="workspace-stack">
            {t.evening.done ? (
              <section className="card black" aria-labelledby="evening-done">
                <div className="card-head">
                  <h2 className="heading with-icon" id="evening-done">
                    <Icon name="check" size={18} />
                    <Text>{t.evening.skipped > 0 ? "Messages done · tomorrow is set" : "All sent · tomorrow is set"}</Text>
                  </h2>
                </div>
                <p className="on-black-muted" style={{ marginTop: 4 }}>
                  {shortDay(t.tomorrow)} · {tr(t.evening.sent === 1 ? "{count} message sent" : "{count} messages sent", { count: t.evening.sent })}
                  {t.evening.skipped > 0 ? " · " + tr("{count} skipped, still in Messages", { count: t.evening.skipped }) : ""}
                </p>
                <Link href="/owner/orders" className="btn inverse sm" style={{ marginTop: 14 }}>
                  <Text>{"Track orders & returns"}</Text> <Icon name="right" />
                </Link>
              </section>
            ) : (
              <section className="card black">
                <div className="card-head">
                  <h2 className="heading"><Text>{"Tomorrow’s replenishment"}</Text></h2>
                </div>
                <p className="on-black-muted" style={{ marginTop: 4 }}>
                  {shortDay(t.tomorrow)} · <Text>Replenish</Text> · <Text>What to buy</Text> · <Text>Quotes</Text> · <Text>Messages</Text>
                  {t.evening.sent > 0 ? " · " + tr("{count} sent so far.", { count: t.evening.sent }) : t.posSynced ? "" : " · " + tr("Review again after today’s sales import.")}
                </p>
                <Link href={t.evening.sent + t.evening.skipped > 0 ? "/owner/messages" : "/owner/replenishment"} className="btn inverse sm" style={{ marginTop: 14 }}>
                  <Text>{t.evening.sent + t.evening.skipped > 0 ? "Finish sending" : "Review replenishment"}</Text> <Icon name="right" />
                </Link>
              </section>
            )}
            {/* The AI Purchasing Assistant, named and one tap away (review r4 nit). */}
            <section className="card assistant-card" aria-labelledby="assistant-title">
              <div className="card-head">
                <h2 className="heading" id="assistant-title">✦ <Text>{"AI Purchasing Assistant"}</Text></h2>
              </div>
              <p className="caption">
                <Text>{"Compares every Supplier's quotes as one order, drafts one counter-offer within your limits, reads their reply, and hands anything else to you. You send every message."}</Text>
              </p>
              <Link href="/owner/quotes" className="btn sm primary" style={{ marginTop: 12, width: "fit-content" }}>
                <Text>{"Compare quotes"}</Text> <Icon name="right" />
              </Link>
            </section>
            {checks.deliveries === 0 && t.returnsToSend.length === 0 && t.returnedOnDelivery.length === 0 && (
              <PlayMorning play={playMorning} staffEntry={chooseRole.bind(null, "staff")} />
            )}
            {t.returnsToSend.map((r) => (
              <section key={r.id} className="card spoiled" aria-label={`Return to send: ${r.ingredient}`}>
                <div className="card-head">
                  <h2 className="heading with-icon red-ink">
                    <Icon name="ret" size={18} />
                    <Text>{"Return to send"}</Text>
                  </h2>
                  {r.value !== null && <b className="red-ink num money">{rm(r.value)}</b>}
                </div>
                <p className="body-text muted" style={{ marginTop: 6 }}>
                  {r.supplier} · {r.ingredient} × {amount(r.quantity, r.unit)} · <b className="ink">{tr("window ends {date}", { date: r.windowEnds })}</b>
                </p>
                <Link href="/owner/messages" className="btn danger sm" style={{ marginTop: 12 }}>
                  <Text>{"Review return"}</Text>
                </Link>
              </section>
            ))}
            {t.returnedOnDelivery.length > 0 && (
              <section className="card">
                <h2 className="heading with-icon">
                  <Icon name="truck" size={18} />
                  <Text>{"Returned on delivery"}</Text>
                </h2>
                <ul className="list">
                  {t.returnedOnDelivery.map((r, i) => (
                    <li key={i} className="row-item">
                      <div className="row-main">
                        <span className="row-name">
                          {r.ingredient} × {amount(r.quantity, r.unit)}
                          <span className="caption" style={{ display: "block" }}>
                            {r.supplier} · <Text>handed back to the driver, nothing to claim</Text>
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
                <Text>{"Today's checks"}</Text>
              </h2>
              <p className="body-text muted" style={{ marginTop: 6 }}>
                {checks.deliveries === 0 ? tr("No delivery checked yet · {count} expected today.", { count: checks.expected }) :
                  tr("{checked} of {expected} deliveries · {manual} of {items} items checked by hand", {
                    checked: checks.deliveries, expected: checks.expected, manual: checks.byHand, items: checks.items,
                  })}
              </p>
              {checks.deliveries > 0 && checks.byHand < checks.items && (
                <p className="caption" style={{ marginTop: 6 }}>
                  {tr("{count} items went into stock without anyone confirming them: check them.", { count: checks.items - checks.byHand })}
                </p>
              )}
            </section>

            {t.staffChanges.length > 0 && (
              <section className="card" aria-labelledby="staff-changes">
                <h2 className="heading with-icon" id="staff-changes">
                  <Icon name="check" size={18} />
                  <Text>{"Shelf count differences"}</Text>
                </h2>
                <ul className="list">
                  {t.staffChanges.map((c) => (
                    <li key={c.product} className="row-item">
                      <div className="row-main">
                        <span className="thumb sm" aria-hidden="true">
                          <ProductPhoto name={c.product} />
                        </span>
                        <span className="row-name">
                          {c.product}
                          <span className="caption" style={{ display: "block" }}>
                            {tr(c.reason ?? "No reason given")}
                            {c.by ? ` · ${c.by}` : ""}
                          </span>
                        </span>
                        <s className="strike num" aria-label={`shelf target ${c.planned}`}>
                          {c.planned}
                        </s>
                        <b className="num" aria-label={`counted ${c.actual}`}>
                          {c.actual}
                        </b>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

          </div>
        </div>
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
