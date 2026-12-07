import Link from "next/link";
import type { OnlineOrdersQuery } from "../../../packages/screens/shop";
import { Icon, type IconName } from "../../../ui/icons";
import { explainShop, localeTags, translate, type Locale } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopFulfilment, shopOnline } from "../../store";
import { OWNER_READY } from "../tabs";
import { CustomerOrderCards, SupplierOrderCards } from "./order-list";
import { loadOrderReturns, OrderReturns } from "./returns";
import "./orders.css";

export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "customers", label: "Orders", icon: "cart" },
  { key: "suppliers", label: "Purchases", icon: "cube" },
  { key: "returns", label: "Returns", icon: "ret" },
] as const;
type View = typeof VIEWS[number]["key"];
type Filters = Pick<OnlineOrdersQuery, "search" | "days" | "status">;
type Query = { view?: string | string[]; page?: string | string[]; q?: string | string[]; days?: string | string[]; status?: string | string[]; problem?: string | string[]; open?: string | string[] };
const PAGE_SIZE = 10;

function ordersUrl(view: View, filters?: Filters, page = 1) {
  const query = new URLSearchParams({ view });
  if (filters?.search) query.set("q", filters.search);
  if (filters?.days) query.set("days", String(filters.days));
  if (filters?.status && filters.status !== "all") query.set("status", filters.status);
  if (page > 1) query.set("page", String(page));
  return `/owner/orders?${query}`;
}

function SummaryCard({ label, count, note, href, icon, color }: {
  label: string; count: string; note?: string; href: string; icon: IconName; color: "blue" | "gold" | "red" | "violet";
}) {
  return (
    <Link href={href} className="orders-summary-card" data-color={color}>
      <span className="orders-summary-icon"><Icon name={icon} size={28} /></span>
      <span className="orders-summary-text">
        <span>{label}</span>
        <span className="orders-summary-value"><b>{count}</b>{note && <small>{note}</small>}</span>
      </span>
      <Icon name="right" size={16} />
    </Link>
  );
}

function FiltersForm({ view, filters, locale }: { view: View; filters: Filters; locale: Locale }) {
  const t = (text: string) => translate(locale, text);
  return (
    <form action="/owner/orders" className="orders-filters" aria-label={t("Filter orders")} key={ordersUrl(view, filters)}>
      <label className="orders-search">
        <span className="visually-hidden">{t("Search orders")}</span>
        <Icon name="zoom" size={19} />
        <input name="q" type="search" maxLength={100} defaultValue={filters.search} placeholder={t("Search by ID, name or product")} />
      </label>
      <div className="orders-filter-field">
        <select name="days" aria-label={t("Order date")} defaultValue={filters.days}>
          <option value={0}>{t("All time")}</option>
          <option value={1}>{t("Today")}</option>
          <option value={7}>{t("Last 7 days")}</option>
        </select>
      </div>
      <div className="orders-filter-field">
        <select name="view" aria-label={t("Order type")} defaultValue={view}>
          <option value="customers">{t("Customer")}</option>
          <option value="suppliers">{t("Supplier")}</option>
        </select>
      </div>
      <div className="orders-filter-field">
        <select name="status" aria-label={t("Status")} defaultValue={filters.status}>
          <option value="all">{t("All statuses")}</option>
          <option value="active">{t("Active orders")}</option>
          <option value="closed">{t("Closed orders")}</option>
          {view === "suppliers" && <option value="incoming">{t("Incoming deliveries")}</option>}
        </select>
      </div>
      <button type="submit" className="btn sm">{t("Apply filters")}</button>
    </form>
  );
}

export default async function OwnerOrdersPage({ searchParams }: { searchParams: Promise<Query> }) {
  await requireRole("owner");
  const [locale, query, online, fulfilment] = await Promise.all([currentLanguage(), searchParams, shopOnline(), shopFulfilment()]);
  const view = VIEWS.find(({ key }) => key === query.view)?.key ?? "customers";
  const page = typeof query.page === "string" && /^[1-9]\d{0,6}$/.test(query.page) ? Number(query.page) : 1;
  const filters: Filters = {
    search: typeof query.q === "string" ? query.q.trim().slice(0, 100) : "",
    days: query.days === "1" || query.days === "7" ? Number(query.days) : 0,
    status: query.status === "active" || query.status === "closed" || (query.status === "incoming" && view === "suppliers") ? query.status : "all",
  };
  const openOrder = typeof query.open === "string" && /^SV-\d{1,8}$/.test(query.open) ? query.open : undefined;
  const selection = { ...filters, limit: PAGE_SIZE + 1, offset: (page - 1) * PAGE_SIZE };
  const ownerOnline = online.owner();
  const [customerStats, supplierStats, returnData, customerOrders, supplierOrders] = await Promise.all([
    ownerOnline.orderCounts(), fulfilment.orderCounts(), loadOrderReturns(),
    view === "customers" ? ownerOnline.orders(selection) : [],
    view === "suppliers" ? fulfilment.journeys(selection) : [],
  ]);
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const number = (value: number) => value.toLocaleString(localeTags[locale]);
  const next = supplierStats.next ? new Intl.DateTimeFormat(localeTags[locale], {
    day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur",
  }).format(new Date(supplierStats.next)) : null;
  const length = customerOrders.length + supplierOrders.length;
  return (
    <main className="owner-orders-screen">
      <PageHeader title="Orders & returns" subtitle="Track customer orders, supplier purchases and returns." />
      <div className="page detail-orders owner-orders">
        <nav className="owner-order-nav" aria-label={t("Orders & returns")}>
          {VIEWS.map(({ key, label, icon }) => (
            <Link key={key} href={ordersUrl(key)} aria-current={key === view ? "page" : undefined}><Icon name={icon} />{t(label)}</Link>
          ))}
        </nav>
        <div className="orders-summary">
          <SummaryCard label={t("Customer orders")} count={number(customerStats.total)} icon="cart" color="blue"
            note={customerStats.today ? t("+{count} today", { count: customerStats.today }) : undefined} href={ordersUrl("customers")} />
          <SummaryCard label={t("Supplier orders")} count={number(supplierStats.total)} icon="cube" color="gold"
            note={supplierStats.today ? t("+{count} today", { count: supplierStats.today }) : undefined} href={ordersUrl("suppliers")} />
          <SummaryCard label={t("Returns & refunds")} count={number(returnData.pending)} icon="ret" color="red"
            note={returnData.pending ? t("Action needed") : undefined} href={ordersUrl("returns")} />
          <SummaryCard label={t("Incoming deliveries")} count={number(supplierStats.incoming)} icon="truck" color="violet"
            note={next ? t("Next {date}", { date: next }) : undefined} href={ordersUrl("suppliers", { search: "", days: 0, status: "incoming" })} />
        </div>
        {typeof query.problem === "string" && (
          <p className="card amber caption" role="alert">{explainShop(locale, query.problem.slice(0, 500))}</p>
        )}
        {view === "returns" ? <OrderReturns locale={locale} data={returnData} /> : (
          <>
            <FiltersForm view={view} filters={filters} locale={locale} />
            <section className="owner-orders-results" aria-label={t("Order history")}>
              {length === 0 ? <p className="orders-empty">{t("No orders match these filters.")}</p>
                : view === "customers" ? <CustomerOrderCards orders={customerOrders.slice(0, PAGE_SIZE)} locale={locale} openOrder={openOrder} />
                  : <SupplierOrderCards orders={supplierOrders.slice(0, PAGE_SIZE)} locale={locale} />}
              {(length > 0 || page > 1) && <footer className="order-pagination">
                {length > 0 && <span>{t("Showing {from}–{to}", { from: selection.offset + 1, to: selection.offset + Math.min(PAGE_SIZE, length) })}</span>}
                <nav aria-label={t("Order history pages")}>
                  {page > 1 && <Link href={ordersUrl(view, filters, page - 1)} className="btn sm" aria-label={t("Previous page")}><Icon name="back" size={17} /></Link>}
                  <span aria-current="page">{number(page)}</span>
                  {length > PAGE_SIZE && <Link href={ordersUrl(view, filters, page + 1)} className="btn sm" aria-label={t("Next page")}><Icon name="right" size={17} /></Link>}
                </nav>
              </footer>}
            </section>
          </>
        )}
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
