import Link from "next/link";
import { Icon, type IconName } from "../../ui/icons";
import { amount, clock12, rm, rmWhole } from "../../ui/owner/format";
import { PosUpload } from "../../ui/owner/pos-upload";
import { SalesTrends } from "../../ui/owner/sales-trends";
import { TabBar } from "../../ui/tabbar";
import { dayLabel } from "../../ui/thumbs";
import { ProductLabel, ProductPhoto } from "../../ui/product-photo";
import { currentLanguage } from "../language";
import { demoStore } from "../demo-store";
import { requireRole } from "../session";
import { PlayMorning } from "../../ui/owner/play-morning";
import { chooseRole } from "../actions";
import { importPos, importSamplePos, playMorning } from "./actions";
import { OWNER_READY } from "./tabs";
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

const trailingPackSize = /^(.+?)\s+(\d+(?:[.,]\d+)?(?:\s*[x\u00d7]\s*\d+(?:[.,]\d+)?)?\s*(?:kg|g|ml|l|pcs))$/i;

export default async function OwnerTodayPage({ searchParams }: { searchParams: Promise<{ upload?: string | string[] }> }) {
  await requireRole("owner");
  const [store, locale, query] = await Promise.all([demoStore(), currentLanguage(), searchParams]);
  const owner = store.owner();
  const [t, summary] = await Promise.all([owner.today(), owner.workspace.overview()]);
  const tr = (key: string, params?: Record<string, string | number>) => translate(locale, key, params);
  const formatDay = (date: string) => dayLabel(date, locale);
  const { checks } = t;
  const upload = query.upload;
  const forDay = typeof upload === "string" && t.missingSalesDays.includes(upload) ? formatDay(upload) : null;
  const actionHref = t.evening.done ? "/owner/orders" : t.evening.sent + t.evening.skipped > 0 ? "/owner/messages" : "/owner/replenishment";
  const actionLabel = t.evening.done ? "Track orders & returns" : actionHref === "/owner/messages" ? "Finish sending" : "Review replenishment";
  const pending = Math.max(0, checks.expected - checks.deliveries);
  const morning = checks.deliveries === 0 && t.returnsToSend.length === 0 && t.returnedOnDelivery.length === 0;
  const numbers = new Intl.NumberFormat(localeTags[locale]);
  const sellOuts = t.sellOuts.items;
  const largestSeller = summary.bestSellers[0]?.units ?? 1;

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
              {t.posSynced && summary.stockRisks === 0 && pending === 0 && sellOuts.length === 0 && t.returnsToSend.length === 0 && <p className="caption">{tr("No current alerts.")}</p>}
            </div>
          </section>
          <section className="card dashboard-panel dashboard-operations" aria-labelledby="quick-actions">
            <header className="dashboard-panel-head"><h2 className="heading" id="quick-actions">{tr("Quick actions")}</h2></header>
            <div className="dashboard-ops-body">
              <PosUpload synced={t.posSynced} last={t.posImport} format={t.posFormat} forDay={forDay} importPos={importPos} importSample={importSamplePos}
                demoExtras={morning ? <PlayMorning play={playMorning} staffEntry={chooseRole.bind(null, "staff")} /> : undefined}
                uploadDetails={t.missingSalesDays.length > 0 && <details className="inline-evidence">
                  <summary>{tr("Missing POS days ({count})", { count: t.missingSalesDays.length })}</summary>
                  <ul className="list">{t.missingSalesDays.map(day => <li className="missing-day" key={day}>
                    <span>{formatDay(day)}</span><Link href={`/owner?upload=${day}#pos`} className="btn quiet text-btn">{tr("Upload {date}", { date: formatDay(day) })}</Link>
                  </li>)}</ul>
                </details>}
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
                    <ul className="list">{t.returnedOnDelivery.map((r, i) => <li key={i}>{r.ingredient} × {amount(r.quantity, r.unit)} · {r.supplier}</li>)}</ul>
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
