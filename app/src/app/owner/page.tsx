import Link from "next/link";
import { Icon, type IconName } from "../../ui/icons";
import { amount, clock12, rm, rmWhole } from "../../ui/owner/format";
import { PosUpload } from "../../ui/owner/pos-upload";
import { SalesTrends } from "../../ui/owner/sales-trends";
import { TabBar } from "../../ui/tabbar";
import { dayLabel } from "../../ui/thumbs";
import { ProductLabel, ProductPhoto } from "../../ui/product-photo";
import { assistantWords } from "../../packages/screens/connections";
import { appStore, shopKits, shopMorning, shopNegotiation, shopOnline, shopSetup, shopWaste } from "../store";
import { LessWasteCard } from "../../ui/owner/less-waste";
import { FestivalCards } from "../../ui/owner/festival-card";
import { confirmFestivalDate } from "./kits/actions";
import { OnlineCards } from "../../ui/owner/online-cards";
import { OnlinePaymentCards } from "../../ui/owner/online-payments";
import { bookRiderAnyway, paymentProblemSeen, refundOnline } from "./payments/actions";
import { okCountCheck, tickDoorPayment } from "./shop/actions";
import { MorningLine } from "../../ui/owner/morning-line";
import { PushAlerts } from "../../ui/push-alerts";
import { pushState, subscribePush, testPush, unsubscribePush } from "../push-actions";
import { ImportLines } from "../../ui/owner/import-lines";
import { undoImport } from "./setup/actions";
import "./setup/setup.css";
import "./waste/waste.css";
import { requireRole } from "../session";
import { appMode } from "../mode";
import { PlayMorning } from "../../ui/owner/play-morning";
import { chooseRole } from "../actions";
import { importPos, importSamplePos, playMorning, saveBaseline } from "./actions";
import { ShiftReport } from "../../ui/owner/shift-report";
import { AutoOrderedCard } from "../../ui/owner/trust-ladder";
import { MessageAct } from "../../ui/owner/trust-actions";
import { cancelAutoOrder, readWrongOrder } from "./suppliers/trust-actions";
import { sendToSupplier } from "./suppliers/actions";
import { OWNER_READY } from "./tabs";
import "./ready/ready.css";
import { currentLanguage } from "../language";
import { localeTags, translate } from "../../ui/locale";

import "./dashboard.css";

export const dynamic = "force-dynamic";

function DashboardIcon({ name, tone = "navy" }: { name: IconName; tone?: "navy" | "gold" | "amber" | "red" }) {
  return <span className="dashboard-icon" data-tone={tone} aria-hidden="true"><Icon name={name} size={17} stroke={1.8} /></span>;
}

function DashboardKpi({ label, value, period, icon, tone, href, status }: {
  label: string; value: string; period: string; icon: IconName;
  tone?: "navy" | "gold" | "amber"; href?: string; status?: string;
}) {
  return (
    <div className="dashboard-kpi">
      <dt>
        {href ? <Link className="dashboard-kpi-link" href={href}>{label}<Icon name="right" size={13} /></Link> : label}
        <DashboardIcon name={icon} tone={tone} />
      </dt>
      <dd className="dashboard-value">{value}</dd>
      <dd className="dashboard-period">{period}{status && <span className="dashboard-status" data-status="pending">{status}</span>}</dd>
    </div>
  );
}

const trailingPackSize = /^(.+?)\s+(\d+(?:[.,]\d+)?(?:\s*[x×]\s*\d+(?:[.,]\d+)?)?\s*(?:kg|g|ml|l|pcs))$/i;

// Owner Overview (pic/04 screen 1, Stockvia dashboard): the real shop's morning line and cards first, then
// four numbers, the week's sales, and three panels (best sellers, what needs attention, quick actions).
export default async function OwnerTodayPage({ searchParams }: { searchParams: Promise<{ upload?: string | string[]; only?: string | string[]; problem?: string | string[] }> }) {
  await requireRole("owner");
  // The real shop shows none of the demo's parts (build review round 1, gap 7): no sample export, no played morning.
  const shop = appMode(process.env) === "shop";
  const [store, locale, query] = await Promise.all([appStore(), currentLanguage(), searchParams]);
  const owner = store.owner();
  // The shift report last: opening it is recorded as a look (the next visit counts from this one).
  const [t, summary] = await Promise.all([owner.today(), owner.workspace.overview()]);
  const shift = await owner.shift();
  // The real shop: offers waiting for the Owner's Yes (ticket real-shop/06).
  const loop = await shopNegotiation();
  const offers = loop ? await loop.board() : null;
  // The trust ladder (ticket real-shop/19): track records and Stockvia's own orders this week, for the shift report.
  const trust = loop ? await loop.trust() : null;
  const autoOrdered = offers ? offers.done.filter((o) => o.order?.placedBy === "agent" && o.order.status !== "cancelled") : [];
  // The real shop: each sales import of the week, with Undo for 24 hours (ticket real-shop/09).
  const setup = await shopSetup();
  const imports = setup ? await setup.imports() : null;
  // The real shop: the morning line, first on the page, with whether the 07:30 push reached a phone (ticket real-shop/13).
  const morningJobs = await shopMorning();
  const [morningLine, morningPush, alerts] = morningJobs ? await Promise.all([morningJobs.line(locale), morningJobs.push(), pushState()]) : [null, null, null];
  // The real shop: the customer shop's cards (share the page, door payments to tick, orders not set aside; ticket real-shop/11).
  const onlineShop = await shopOnline();
  const onlineHome = onlineShop ? await onlineShop.owner().home(locale) : null;
  // Online payment (ticket real-shop/12): paid today, refunds to make by hand, riders held, payments to check.
  const payments = onlineShop ? onlineShop.payments() : null;
  const [paymentState, paymentsHome] = payments
    ? await Promise.all([payments.state(), Promise.all([payments.today(), payments.refunds(), payments.problems(), payments.ridersHeld()]).then(([today, refunds, problems, riders]) => ({ today, refunds, problems, riders }))])
    : [null, null];
  // The real shop: a festival within 8 weeks, with its Festival Kits and a gazetted date to confirm (ticket real-shop/15).
  const festivalKits = await shopKits();
  const festivals = festivalKits ? await festivalKits.alerts() : null;
  // The real shop: Less waste this month and the batches near their date (design 48, 51; ticket real-shop/20).
  const waste = await shopWaste();
  // A failure here never takes the home page down: the card is left out.
  const [lessWaste, nearDate] = waste ? await Promise.all([waste.lessWaste(), waste.nearDate()]).catch(() => [null, null] as const) : [null, null];
  const tr = (key: string, params?: Record<string, string | number>) => translate(locale, key, params);
  const formatDay = (date: string) => dayLabel(date, locale);
  const { checks } = t;
  // "Upload that day" (handoff 12): only a day the list offered is named on the upload card.
  const { upload, only, problem: paymentProblem } = query;
  const forDay = typeof upload === "string" && t.missingSalesDays.includes(upload) ? formatDay(upload) : null;
  const actionHref = t.evening.done ? "/owner/orders" : t.evening.sent + t.evening.skipped > 0 ? "/owner/messages" : "/owner/replenishment";
  const actionLabel = t.evening.done ? "Track orders & returns" : actionHref === "/owner/messages" ? "Finish sending" : "Review replenishment";
  const pending = Math.max(0, checks.expected - checks.deliveries);
  const noMorningYet = !shop && checks.deliveries === 0 && t.returnsToSend.length === 0 && t.returnedOnDelivery.length === 0;
  const numbers = new Intl.NumberFormat(localeTags[locale]);
  const sellOuts = t.sellOuts.items;
  const largestSeller = summary.bestSellers[0]?.units ?? 1;
  const offersWaiting = offers ? offers.ready.length + offers.held.length : 0;
  const shopCards = onlineHome || (paymentsHome && paymentState) || festivals || lessWaste || autoOrdered.length > 0;

  return (
    <main className="owner-today">
      <header className="header">
        <div className="header-text">
          <h1 className="title">{tr("Overview")}</h1>
          <p className="caption"><time dateTime={t.today}>{formatDay(t.today)}</time><span aria-hidden="true"> · </span>{t.bakeryName}</p>
        </div>
        <Link href={actionHref} className="btn primary sm dashboard-primary">{tr(actionLabel)} <Icon name="right" size={15} /></Link>
      </header>

      <div className="page owner-overview">
        {morningLine && morningPush && alerts && (
          <MorningLine
            line={morningLine}
            push={morningPush}
            locale={locale}
            alerts={<PushAlerts locale={locale} audience="owner" publicKey={alerts.publicKey} on={alerts.on} subscribe={subscribePush} unsubscribe={unsubscribePush} test={testPush} />}
          />
        )}
        {only === "staff" && (
          <p className="card amber caption" role="status">
            {tr("That page is Staff's (receiving, shelf check). You are signed in as the Owner: switch to Staff on the entry screen to see it.")}
          </p>
        )}
        {shopCards && (
          <div className="dashboard-shop-cards">
            {onlineHome && <OnlineCards locale={locale} home={onlineHome} tick={tickDoorPayment} count={okCountCheck} />}
            {paymentsHome && paymentState && (
              <OnlinePaymentCards locale={locale} home={paymentsHome} live={paymentState.live} refund={refundOnline} bookAnyway={bookRiderAnyway} seen={paymentProblemSeen}
                problem={typeof paymentProblem === "string" ? paymentProblem.slice(0, 300) : null} />
            )}
            {festivals && <FestivalCards locale={locale} alerts={festivals} confirm={confirmFestivalDate} />}
            {lessWaste && nearDate && <LessWasteCard locale={locale} card={lessWaste} nearDate={nearDate.length} />}
            {autoOrdered.length > 0 && (
              <AutoOrderedCard
                orders={autoOrdered}
                locale={locale}
                readWrong={(id) => <MessageAct action={readWrongOrder} label="Read wrong" busy="Saving…" hidden={{ id }} send={sendToSupplier} />}
                cancel={(id) => <MessageAct action={cancelAutoOrder} label="Cancel order" busy="Cancelling…" hidden={{ id }} send={sendToSupplier} />}
              />
            )}
          </div>
        )}

        <dl className="dashboard-grid dashboard-kpis">
          <DashboardKpi label={tr("Revenue")} value={t.sales ? rm(t.sales.revenue) : "—"}
            period={tr("Today")} status={t.posSynced ? undefined : tr("POS not synced")} icon="chart" />
          <DashboardKpi label={tr("Selling packs")} value={t.sales ? numbers.format(t.sales.units) : "—"}
            period={tr("Today")} icon="box" tone="gold" />
          <DashboardKpi label={tr("Products to review")} value={numbers.format(summary.stockRisks)} period={tr("Current")}
            icon="excl" tone={summary.stockRisks > 0 ? "amber" : "navy"} href="/owner/workspace?view=actions&category=inventory" />
          <DashboardKpi label={tr("Open orders")} value={numbers.format(summary.inbound)} period={tr("Current")}
            icon="cart" href="/owner/orders" />
        </dl>

        <ShiftReport shift={shift} locale={locale} saveBaseline={saveBaseline} trust={trust} />

        <div className="dashboard-grid">
          <SalesTrends daily={summary.daily} period={{ from: summary.week[0]!.date, to: t.today }} locale={locale} dashboard />
          <section className="card dashboard-panel dashboard-sellers" aria-labelledby="top-sellers">
            <header className="dashboard-panel-head"><h2 id="top-sellers" className="heading">{tr("Best sellers · last 7 days")}</h2></header>
            {summary.bestSellers.length ? <ol>
              {summary.bestSellers.map(({ product, units }, i) => {
                const [, name = product, packSize] = trailingPackSize.exec(product) ?? [];
                return <li key={product}>
                  <span className="seller-rank">{i + 1}</span>
                  <ProductPhoto name={product} />
                  <div className="seller-description" translate="no">
                    <span className="seller-name">{name}</span>
                    {packSize && <span className="seller-spec">{packSize}</span>}
                  </div>
                  <strong className="seller-quantity num" aria-label={tr("{count} sold", { count: units })}>{numbers.format(units)}</strong>
                  <span className="seller-bar" aria-hidden="true"><span style={{ width: `${100 * units / largestSeller}%` }} /></span>
                </li>;
              })}
            </ol> : <p className="caption">{tr("No sales recorded for this period.")}</p>}
          </section>
          <section className="card dashboard-panel dashboard-attention" aria-labelledby="needs-attention">
            <header className="dashboard-panel-head"><h2 className="heading" id="needs-attention">{tr("Needs attention")}</h2><Link href="/owner/workspace?view=actions" className="btn quiet text-btn">{tr("Action center")} <Icon name="right" size={15} /></Link></header>
            <div className="dashboard-queue">
              {offers && offersWaiting > 0 && <section className="dashboard-claim" aria-label={tr("Ready to order")}>
                <Link href="/owner/ready"><DashboardIcon name="cart" tone="gold" /><span className="dashboard-alert-label"><b>{tr("Ready to order")}</b><small>{tr("{ready} offers wait for your Yes · {held} for you to decide", { ready: offers.ready.length, held: offers.held.length })}</small></span><b className="dashboard-count num">{numbers.format(offersWaiting)}</b><Icon name="right" size={15} /></Link>
              </section>}
              {!t.posSynced && <Link href="#pos"><DashboardIcon name="clock" tone="amber" /><span className="dashboard-alert-label">{tr("Today’s POS export is missing")}</span><Icon name="right" size={15} /></Link>}
              {summary.stockRisks > 0 && <Link href="/owner/workspace?view=actions&category=inventory"><DashboardIcon name="excl" tone="amber" /><span className="dashboard-alert-label">{tr("Low stock or expiry risk")}</span><b className="dashboard-count num">{numbers.format(summary.stockRisks)}</b><Icon name="right" size={15} /></Link>}
              {pending > 0 && <Link href="#store-activity"><DashboardIcon name="truck" /><span className="dashboard-alert-label">{tr("Pending deliveries")}</span><b className="dashboard-count num">{numbers.format(pending)}</b><Icon name="right" size={15} /></Link>}
              {sellOuts.length > 0 && <details className="dashboard-sellouts">
                <summary><DashboardIcon name="box" tone="red" /><span className="dashboard-alert-label">{tr(t.sellOuts.scope === "today" ? "Sold out early" : "Sold out early · last 7 days")}</span>
                  <b className="dashboard-count num">{numbers.format(sellOuts.length)}</b><Icon name="right" size={15} />
                </summary>
                <ul className="list">{sellOuts.map(s => <li key={`${s.date}-${s.product}`}>
                  <Link href={`/owner/sell-out/${encodeURIComponent(s.product)}?date=${s.date}`} className="stockout-link">
                    <ProductLabel name={s.product} />
                    <span className="caption num">{tr("{count} sold", { count: s.sold })} · {formatDay(s.date)} · {clock12(s.soldOutAt)}</span>
                    <Icon name="right" size={14} />
                  </Link>
                </li>)}</ul>
              </details>}
              {t.returnsToSend.map(r => <section key={r.id} className="dashboard-claim" aria-label={tr("Return to send: {product}", { product: r.ingredient })}>
                <Link href="/owner/messages"><DashboardIcon name="ret" tone="amber" /><span className="dashboard-alert-label"><b>{r.ingredient} × {amount(r.quantity, r.unit)}</b><small>{r.supplier} · {tr("window ends {date}", { date: r.windowEnds })}</small></span>{r.value !== null && <b className="num">{rm(r.value)}</b>}<Icon name="right" size={15} /></Link>
              </section>)}
              {t.posSynced && summary.stockRisks === 0 && pending === 0 && sellOuts.length === 0 && t.returnsToSend.length === 0 && offersWaiting === 0 && <p className="caption">{tr("No current alerts.")}</p>}
            </div>
          </section>
          <section className="card dashboard-panel dashboard-operations" aria-labelledby="quick-actions">
            <header className="dashboard-panel-head"><h2 className="heading" id="quick-actions">{tr("Quick actions")}</h2></header>
            <div className="dashboard-ops-body">
              {/* The AI Purchasing Assistant, named and one tap away (review r4 nit). */}
              <section className="dashboard-assistant" aria-labelledby="assistant-title">
                <h3 id="assistant-title"><span aria-hidden="true">✦ </span>{tr("AI Purchasing Assistant")}</h3>
                <p className="caption">{tr(assistantWords(process.env))}</p>
                <Link href={shop ? "/owner/ready" : "/owner/quotes"} className="btn sm">{tr(shop ? "Ready to order" : "Compare quotes")} <Icon name="right" size={15} /></Link>
              </section>
              <PosUpload synced={t.posSynced} last={t.posImport} format={t.posFormat} forDay={forDay} importPos={importPos} importSample={shop ? undefined : importSamplePos}
                demoExtras={noMorningYet ? <PlayMorning play={playMorning} staffEntry={chooseRole.bind(null, "staff")} /> : undefined}
                uploadDetails={<>
                  {t.missingSalesDays.length > 0 && <details className="inline-evidence">
                    <summary>{tr("Missing POS days ({count})", { count: t.missingSalesDays.length })}</summary>
                    <p className="caption">{tr(t.missingSalesDays.length === 1 ? "No sales in for {count} day this week. Tomorrow’s plan leaves it out." : "No sales in for {count} days this week. Tomorrow’s plan leaves them out.", { count: t.missingSalesDays.length })}</p>
                    <ul className="list">{t.missingSalesDays.map(day => <li className="missing-day" key={day}>
                      <span>{formatDay(day)}</span><Link href={`/owner?upload=${day}#pos`} className="btn quiet text-btn">{tr("Upload {date}", { date: formatDay(day) })}</Link>
                    </li>)}</ul>
                  </details>}
                  {imports && <ImportLines imports={imports} locale={locale} undo={undoImport} />}
                </>}
              >
                <section className="dashboard-activity" id="store-activity" aria-labelledby="checks-title">
                  <h3 id="checks-title">{tr("Today's checks")}</h3>
                  <dl className="activity-facts">
                    <div><dt>{tr("Deliveries checked")}</dt><dd>{checks.deliveries} / {checks.expected}</dd></div>
                    <div><dt>{tr("Manual inspection")}</dt><dd>{checks.byHand} / {checks.items}</dd></div>
                    <div><dt>{tr("Waste today")}</dt><dd>{rmWhole(t.waste.value)}
                      {t.waste.lines > 0 && <small>{tr(t.waste.lines === 1 ? "{count} product thrown away" : "{count} products thrown away", { count: t.waste.lines })}</small>}</dd></div>
                    <div><dt>{tr("Tomorrow’s replenishment")}</dt><dd>{formatDay(t.tomorrow)}
                      {t.evening.done && <small>{tr(t.evening.skipped > 0 ? "Messages done · tomorrow is set" : "All sent · tomorrow is set")}</small>}
                      {t.evening.sent > 0 && <small>{tr(t.evening.sent === 1 ? "{count} message sent" : "{count} messages sent", { count: t.evening.sent })}</small>}
                      {t.evening.skipped > 0 && <small>{tr("{count} skipped, still in Messages", { count: t.evening.skipped })}</small>}</dd></div>
                  </dl>
                  {checks.deliveries > 0 && checks.byHand < checks.items && <p className="caption red-ink">{tr("{count} items went into stock without anyone confirming them: check them.", { count: checks.items - checks.byHand })}</p>}
                  {t.returnedOnDelivery.length > 0 && <details className="inline-evidence"><summary>{tr("Returned on delivery")} · {t.returnedOnDelivery.length}</summary>
                    <ul className="list">{t.returnedOnDelivery.map((r, i) => <li key={i}>{r.ingredient} × {amount(r.quantity, r.unit)} · {r.supplier} · {tr("handed back to the driver, nothing to claim")}</li>)}</ul>
                  </details>}
                  {t.staffChanges.length > 0 && <section aria-labelledby="staff-changes">
                    <h4 className="heading" id="staff-changes">{tr("Shelf count differences")}</h4>
                    <ul className="list">{t.staffChanges.map(c => <li className="row-item" key={c.product}>
                      <div className="row-main"><span className="row-name"><ProductLabel name={c.product} /><small className="caption staff-reason">{tr(c.reason ?? "No reason given")}{c.by && ` · ${c.by}`}</small></span>
                      <s className="strike num" aria-label={tr("Shelf target {count}", { count: c.planned })}>{c.planned}</s>
                      <b className="num" aria-label={tr("Counted {count}", { count: c.actual })}>{c.actual}</b></div>
                    </li>)}</ul>
                  </section>}
                </section>
              </PosUpload>
            </div>
          </section>
        </div>
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
