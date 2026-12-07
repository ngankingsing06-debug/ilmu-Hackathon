"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useLanguage } from "../language";
import { localeTags, translate } from "../locale";

/**
 * Connect the shop's POS (pic/stockvia-shop-8-pos-connect.png 36–43; computer: 8b). Three panels: which POS,
 * the Loyverse key, what the first pull brings in before saving. Once imported: the status, the one-sale check
 * with Undo for 24 hours, trouble (Trying again, Access removed) with a new key. Stacks on the phone, side by
 * side from 1024 px (pos.css). The key stays in this page's state only until Loyverse accepts it.
 */

type Status = {
  store: string | null; keyEnds: string; connectedAt: string; imported: boolean;
  firstImport: { id: number; receipts: number; lines: number; undoUntil: string } | null;
  lastSaleAt: string | null; lastCheckAt: string | null; state: "connected" | "retrying" | "refused";
  failingSince: string | null; problem: string | null; ownerTold: boolean; notification: boolean;
  sinceFirst: { receipts: number; refunds: number };
  lastReceipt: { receiptId: string; soldAt: string; arrivedAt: string; lines: { product: string; quantity: number }[] } | null;
};
type Preview = {
  receipts: number; lines: number; refunds: number; cancelled: number; customAmounts: number; duplicates: number;
  newProducts: number; skipped: number; covers: { from: string; to: string } | null; firstSale: string | null;
  sample: { products: number; receipts: number; suppliers: number; prices: number; orders: number; events: number } | null;
};
type Answer<T> = { ok: true; value: T } | { ok: false; error: string };
type Synced = { ok: true; receipts: number; lines: number; refunds: number; cancelled: number; newProducts: number } | { ok: false; state: string; reason: string };

export interface PosConnectActions {
  connect(form: FormData): Promise<Answer<{ kind: "stores"; stores: { id: string; name: string }[] } | { kind: "connected"; store: string }>>;
  importFirst(form: FormData): Promise<Answer<{ receipts: number; lines: number; refunds: number; newProducts: number; skipped: number }>>;
  check(): Promise<Answer<Synced>>;
  replaceKey(form: FormData): Promise<Answer<Synced>>;
  undo(): Promise<Answer<{ receipts: number; lines: number }>>;
  disconnect(): Promise<Answer<void>>;
}

const UPLOAD_BRANDS: [string, string, string][] = [
  ["SHub", "StoreHub", "CSV"], ["Qash", "Qashier", "Excel"], ["AC", "AutoCount POS", "Excel"], ["SQL", "SQL POS", "CSV or Excel"], ["…", "Another POS", "CSV or Excel"],
];

/** The hourly check's next run after `iso` (cron at minute 0): Trying again shows when it is (design 8b D3). */
const nextHour = (iso: string) => new Date(Math.floor(Date.parse(iso) / 3_600_000) * 3_600_000 + 3_600_000).toISOString();

export function PosConnect({ status, preview, previewError, actions }: {
  status: Status | null; preview: Preview | null; previewError: string | null; actions: PosConnectActions;
}) {
  const locale = useLanguage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [stores, setStores] = useState<{ id: string; name: string }[] | null>(null);
  const [store, setStore] = useState("");
  const [switchSample, setSwitchSample] = useState(false);
  const n = (v: number) => v.toLocaleString(localeTags[locale]);
  const time = (iso: string) => new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(iso));
  const day = (iso: string) => new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

  /** Runs an action; on success refreshes the page (the server is the truth), on failure shows its words. */
  function act<T>(work: () => Promise<Answer<T>>, then?: (value: T) => void) {
    setError(null);
    setNote(null);
    start(async () => {
      const answer = await work();
      if (!answer.ok) return setError(answer.error);
      then?.(answer.value);
      router.refresh();
    });
  }
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  const synced = (r: Synced) => setNote(r.ok
    ? t(r.receipts === 1 ? "1 new receipt came in" : r.receipts ? "{count} new receipts came in" : "Checked: nothing new", { count: n(r.receipts) })
    : t(r.reason));

  const errorLine = error && <p className="pos-error" role="alert">{t(error)}</p>;
  const busyWords = busy ? <p className="caption" aria-live="polite">{t("Asking Loyverse…")}</p> : null;

  const chooser = (
    <section className="card white pos-panel pos-choose" aria-labelledby="pos-which">
      <h2 className="heading" id="pos-which">{t("Which POS?")}</h2>
      <p className="caption">{t("Its name is on the receipt or the counter screen.")}</p>
      <p className="pos-group">{t("Sales come in by themselves")}</p>
      <div className="pos-brand sel" aria-current="true"><span className="pos-mark">Loy</span><b>Loyverse</b><span className="pos-how">{t("access key")}</span></div>
      <Link href="/owner/setup/connect/sales" className="pos-brand"><span className="pos-mark">Easy</span><span>EasyStore POS</span><span className="pos-how">{t("daily upload for now")}</span></Link>
      <Link href="/owner/setup/connect/sales" className="pos-brand"><span className="pos-mark">Shpfy</span><span>Shopify POS</span><span className="pos-how">{t("daily upload for now")}</span></Link>
      <p className="pos-group">{t("Staff upload the day's export at closing")}</p>
      {UPLOAD_BRANDS.map(([mark, name, how]) => (
        <Link key={name} href="/owner/setup/connect/sales" className="pos-brand"><span className="pos-mark">{mark}</span><span>{t(name)}</span><span className="pos-how">{t(how)}</span></Link>
      ))}
    </section>
  );

  const keyHelp = (
    <ul className="pos-guide">
      <li>{t("In another tab, open Loyverse Back Office → Access Tokens.")}</li>
      <li>{t("+ Add access token, name it Stockvia, no end date, Save, Copy.")}</li>
      <li>{t("Paste it below.")}</li>
    </ul>
  );
  const keyInput = (id: string) => (
    <input id={id} data-ilmu="pos.key" className="pos-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)}
      placeholder={t("Paste the key here")} aria-label={t("Loyverse access key")} />
  );

  // --- Not connected: which POS, the key, and the preview's place (screens 36, 37) --------------------------
  if (!status) {
    return (
      <div className="pos-grid three">
        {chooser}
        <section className="card white pos-panel focus" aria-labelledby="pos-key-title">
          <h2 className="heading" id="pos-key-title">{t("Loyverse access key")}</h2>
          {keyHelp}
          <form onSubmit={(e) => {
            e.preventDefault();
            act(() => actions.connect(form({ key, store })), (v) => {
              if (v.kind === "stores") {
                setStores(v.stores);
                setStore("");
              } else setKey("");
            });
          }}>
            {keyInput("pos-key")}
            {stores && (
              <fieldset className="pos-stores">
                <legend className="strong">{t("Which store is this shop?")}</legend>
                {stores.map((s) => (
                  <label key={s.id} className="pos-store"><input type="radio" name="store" value={s.id} checked={store === s.id} onChange={() => setStore(s.id)} /> {s.name}</label>
                ))}
                <p className="caption">{t("Each store is its own shop: connect another one later, on its own.")}</p>
              </fieldset>
            )}
            <button type="submit" data-ilmu="pos.check" className="btn primary" disabled={busy || key.trim().length < 8 || (stores !== null && !store)}>{t(stores ? "Use this store" : "Check the key")}</button>
          </form>
          {busyWords}{errorLine}
          <p className="caption pos-promise">{t("A key opens your whole Loyverse account. Stockvia reads receipts (with their items and refunds) and store names, adds one sale notification, changes nothing else, keeps no customers' names or phones, and stores the key encrypted.")}</p>
        </section>
        <section className="card white pos-panel pos-later" aria-labelledby="pos-what">
          <h2 className="heading" id="pos-what">{t("What comes in, before saving")}</h2>
          <p className="caption">{t("After Loyverse accepts the key, this shows the receipts, refunds and new products it would bring in. No sale is saved until you tap Import.")}</p>
        </section>
      </div>
    );
  }

  // --- Connected, first pull not imported yet: the preview (screen 38) -------------------------------------
  if (!status.imported) {
    return (
      <div className="pos-grid three">
        {chooser}
        <section className="card white pos-panel" aria-labelledby="pos-key-title" data-ilmu="pos.accepted">
          <h2 className="heading" id="pos-key-title">{t("Loyverse access key")}</h2>
          <p className="pos-live"><span className="pos-dot" aria-hidden="true" /><b>{t("Accepted · {store}", { store: status.store ?? "Loyverse" })}</b></p>
          <p className="caption">{t("Access key · ends {last}", { last: status.keyEnds })}</p>
          <button type="button" className="btn" disabled={busy} onClick={() => act(() => actions.disconnect())}>{t("Use another key")}</button>
          {busyWords}
        </section>
        <section className="card white pos-panel focus" aria-labelledby="pos-what">
          <h2 className="heading" id="pos-what">{t("What comes in, before saving")}</h2>
          {previewError && <><p className="pos-error" role="alert">{t(previewError)}</p><button type="button" className="btn" onClick={() => router.refresh()}>{t("Try again")}</button></>}
          {preview && <>
            <div className="pos-kpis">
              <div><b>{n(preview.receipts)}</b><span>{t("Receipts")}</span></div>
              <div><b>{n(preview.lines)}</b><span>{t("Lines")}</span></div>
              <div><b>{n(preview.newProducts)}</b><span>{t("New products")}</span></div>
            </div>
            <dl className="pos-stats">
              <div><dt>{t("Sales from – to")}</dt><dd>{preview.covers ? `${day(preview.covers.from)} – ${day(preview.covers.to)}` : t("No sales yet")}</dd></div>
              <div><dt>{t("Refunds, put back into stock")}</dt><dd>{n(preview.refunds)}</dd></div>
              <div><dt>{t("Cancelled receipts, left out")}</dt><dd>{n(preview.cancelled)}</dd></div>
              <div><dt>{t("Already imported")}</dt><dd>{n(preview.duplicates)}</dd></div>
              <div><dt>{t("Skipped: a custom amount, no product")}</dt><dd>{n(preview.customAmounts)}</dd></div>
              {preview.skipped > 0 && <div><dt>{t("Skipped: a line that cannot be counted")}</dt><dd>{n(preview.skipped)}</dd></div>}
            </dl>
            {preview.firstSale && (
              <div className="pos-amber">
                <b>{t("Loyverse gave sales from {date}", { date: time(preview.firstSale) })}</b>
                <p className="caption">{t("For last year's CNY and Raya: upload old POS exports, or Loyverse's Unlimited history (USD 5 per store a month, to Loyverse).")}</p>
              </div>
            )}
            {preview.sample && (
              <div className="pos-amber">
                <b>{t("The starter data goes first")}</b>
                <p className="caption">{t("{products} sample products, {receipts} receipts, {suppliers} Suppliers, {prices} prices, {orders} orders and {events} log lines are removed. Nothing of yours is touched. Undo of the import does not bring them back.", {
                  products: n(preview.sample.products), receipts: n(preview.sample.receipts), suppliers: n(preview.sample.suppliers),
                  prices: n(preview.sample.prices), orders: n(preview.sample.orders), events: n(preview.sample.events) })}</p>
                <label className="pos-check">
                  <input type="checkbox" checked={switchSample} onChange={(e) => setSwitchSample(e.target.checked)} />
                  <span>{t("Remove the starter data and import")}</span>
                </label>
              </div>
            )}
            <button type="button" data-ilmu="pos.import" className="btn primary" disabled={busy || (preview.sample !== null && !switchSample)}
              onClick={() => act(() => actions.importFirst(form({ switch: switchSample ? "yes" : "no" })))}>
              {t("Import {lines} lines", { lines: n(preview.lines) })}
            </button>
            <p className="caption">{t("Undo works for 24 hours after importing.")}</p>
          </>}
          {busyWords}{errorLine}
        </section>
      </div>
    );
  }

  // --- Connected and imported: status, the one-sale check, Undo, trouble (screens 39, 40, 43) -------------
  const trouble = status.state !== "connected";
  return (
    <div className="pos-grid two">
      <section className="card white pos-panel" aria-labelledby="pos-status" data-ilmu="pos.connected">
        <div className="pos-head">
          <h2 className="heading" id="pos-status">{t("POS · Loyverse")}</h2>
          <span className={trouble ? "chip line-chip" : "chip solid"}>{t(status.state === "refused" ? "Key stopped working" : status.state === "retrying" ? "Trying again" : "Connected")}</span>
        </div>
        {!trouble && <p className="pos-live"><span className="pos-dot" aria-hidden="true" /><b>{t("Sales come in by themselves")}</b></p>}
        <dl className="pos-stats">
          <div><dt>{t("Store")}</dt><dd>{status.store ?? "Loyverse"}</dd></div>
          <div><dt>{t("Last sale in")}</dt><dd>{status.lastSaleAt ? time(status.lastSaleAt) : t("None yet")}</dd></div>
          <div><dt>{t("Last check")}</dt><dd>{status.lastCheckAt ? time(status.lastCheckAt) : t("None yet")}</dd></div>
          <div><dt>{t("Since the first import")}</dt><dd>{[status.sinceFirst.receipts === 1 ? t("1 receipt") : t("{count} receipts", { count: n(status.sinceFirst.receipts) }),
                status.sinceFirst.refunds === 1 ? t("1 refund") : t("{count} refunds", { count: n(status.sinceFirst.refunds) })].join(t(", "))}</dd></div>
          <div><dt>{t("Sale notification")}</dt><dd>{t(status.notification ? "On · checked every hour too" : "Off · checked every hour")}</dd></div>
          <div><dt>{t("Access")}</dt><dd>{t("Access key · ends {last}", { last: status.keyEnds })}</dd></div>
        </dl>
        <p className="caption">{t("A receipt cancelled in Loyverse is taken out here too. Nothing is counted twice. The daily upload is not needed.")}</p>
        <p className="caption">{t("Disconnect keeps the sales already in and removes Stockvia's key and sale notification. Also delete the key in Loyverse → Access Tokens.")}</p>
        <div className="pos-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => act(() => actions.check(), synced)}>{t("Check now")}</button>
          <button type="button" className="btn quiet text-btn" disabled={busy}
            onClick={() => { if (window.confirm(t("Disconnect Loyverse? Sales already in Stockvia stay. Also delete the key in Loyverse's Access Tokens."))) act(() => actions.disconnect()); }}>
            {t("Disconnect")}
          </button>
        </div>
        {busyWords}{note && <p className="caption" aria-live="polite">{note}</p>}{errorLine}
      </section>
      <div className="pos-side">
        {trouble && (
          <section className="card pos-amber pos-panel" aria-labelledby="pos-trouble">
            <h2 className="heading" id="pos-trouble">{t(status.state === "refused" ? "Key stopped working" : "Trying again")}</h2>
            <p className="caption">{t(status.state === "refused"
              ? "Loyverse refused the key twice: it was deleted in Access Tokens. Paste a new key: the sales since come in, as far back as Loyverse gives. Until then stock is estimated."
              : "Loyverse did not answer at the last check. Stockvia tries again at the next hourly check or sale, and tells you on the bell after 3 hours. Until then stock is estimated from usual sales.")}</p>
            {status.failingSince && <p className="caption">{t("Since {time}", { time: time(status.failingSince) })}</p>}
            {status.state === "retrying" && status.lastCheckAt && <p className="caption">{t("Next check {time}", { time: time(nextHour(status.lastCheckAt)) })}</p>}
            {status.problem && <p className="caption">{t("Loyverse said: {words}", { words: status.problem })}</p>}
            {status.state === "refused" && <form onSubmit={(e) => { e.preventDefault(); act(() => actions.replaceKey(form({ key })), (r) => { setKey(""); synced(r); }); }}>
              <label className="strong" htmlFor="pos-new-key">{t("Paste a new key")}</label>
              {keyInput("pos-new-key")}
              <button type="submit" className="btn" disabled={busy || key.trim().length < 8}>{t("Check the key")}</button>
            </form>}
          </section>
        )}
        {(status.firstImport || !status.lastReceipt) && (
          <section className="card white pos-panel pos-gold" aria-labelledby="pos-one-sale">
            <h2 className="heading" id="pos-one-sale">{t("Check it: one sale at the counter")}</h2>
            <p className="caption">{t("Ring up one item at the counter. It shows here when the sale notification comes, or tap Check now. Cancel it in Loyverse and check again: it is taken out.")}</p>
            {status.lastReceipt ? (
              <p className="pos-live"><span className="pos-dot" aria-hidden="true" /><span>
                <b>{t("Newest sale in: {items}", { items: status.lastReceipt.lines.map((l) => `${l.product} × ${n(l.quantity)}`).join(", ") })}</b><br />
                <span className="caption">{t("Rung up {sold} · in Stockvia {arrived}", { sold: time(status.lastReceipt.soldAt), arrived: time(status.lastReceipt.arrivedAt) })}</span>
              </span></p>
            ) : <p className="caption">{t("No sale from Loyverse yet.")}</p>}
            {status.firstImport && <>
            <p className="caption">{t("Imported: {lines} lines, {receipts} receipts.", { lines: n(status.firstImport.lines), receipts: n(status.firstImport.receipts) })}</p>
            <p className="caption">{t("Undo takes out the import and every sale that came in since, and disconnects Loyverse. The sample data stays removed.")}</p>
            <div className="pos-head">
              <span className="caption">{t("Undo this import until {time}", { time: time(status.firstImport.undoUntil) })}</span>
              <button type="button" className="btn sm" disabled={busy}
                onClick={() => { if (window.confirm(t("Undo takes out the import and every sale that came in since, and disconnects Loyverse. The sample data stays removed."))) act(() => actions.undo()); }}>
                {t("Undo")}
              </button>
            </div>
            </>}
          </section>
        )}
        <Link href="/owner/setup/connect/items" className="card white pos-panel pos-next">
          <b>{t("Next: items you reorder, today's count ›")}</b>
          <span className="caption">{t(trouble ? "Step 2 of 4." : "Step 2 of 4. Sales now come in by themselves.")}</span>
        </Link>
      </div>
    </div>
  );
}
