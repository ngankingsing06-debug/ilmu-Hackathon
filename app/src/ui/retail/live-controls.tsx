"use client";

import { useLanguage } from "./i18n";
import { useState, type FormEvent, type ReactNode } from "react";
import { pageSize, useRead, useRetail } from "../../retail/live-state";
import type { Command, ReadQuery, ReadResult, Resource } from "../../retail/contracts";
import { Empty, Glyph, Modal, Panel, Tag } from "./view";

type CursorPage<T> = { items: T[]; nextCursor: string | null; previousCursor: string | null; total?: number };
type ListResource = { [R in Resource]: ReadResult<R> extends CursorPage<unknown> ? R : never }[Resource];
type Row<R extends ListResource> = ReadResult<R> extends CursorPage<infer T> ? T : never;
export type Column<T> = { label: string; render: (item: T) => ReactNode };

export function useDisplay() {
  const { session: { workspace } } = useRetail();
  const { locale } = useLanguage();
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: workspace.currency });
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return {
    money: (value: number | undefined | null) => value == null ? "—" : currency.format(value),
    quantity: (value: number | undefined | null) => value == null ? "—" : number.format(value),
    percentage: (value: number | null) => value == null ? "—" : percent.format(value),
    date: (value: string | null) => value ? day.format(new Date(`${value}T00:00:00Z`)) : "—",
  };
}

export function useAllowed(action: Command) {
  return useRetail().session.actions.includes(action);
}

export function RemoteState({ error, retry, loading }: { error?: Error; retry?: () => void; loading?: boolean }) {
  const { t } = useLanguage();
  return loading ? <div className="rp-loading" role="status"><span /> {" " + t("Loading records…")}</div>
    : <div className="rp-stack"><p className="rp-inline-error" role="alert">{t(error?.message ?? "The data is unavailable.")}</p>{retry && <div><button type="button" className="rp-btn rp-outline" onClick={retry}>{t("Retry")}</button></div>}</div>;
}

export function DataTable<T>({ label, items, columns, rowKey, className = "" }: { label: string; items: T[]; columns: Column<T>[]; rowKey: (item: T) => string; className?: string }) {
  const { t } = useLanguage();
  if (!items.length) return <Empty title={t("No records found")} description={t("Try changing the filters or search terms.")} />;
  return <div className={`rp-table-wrap rp-adaptive-table ${className}`}><table role="table" aria-label={t(label)}><thead role="rowgroup"><tr role="row">{columns.map(({ label: heading }) => <th role="columnheader" scope="col" key={heading}>{t(heading)}</th>)}</tr></thead>
    <tbody role="rowgroup">{items.map((item) => <tr role="row" key={rowKey(item)}>{columns.map(({ label: heading, render }, index) => index === 0 ? <th role="rowheader" scope="row" key={heading}>{render(item)}</th> : <td role="cell" key={heading}><span className="rp-mobile-cell-label" aria-hidden="true">{t(heading)}</span><div>{render(item)}</div></td>)}</tr>)}</tbody>
  </table></div>;
}

export function PageControls<T>({ page, move }: { page: CursorPage<T>; move: (cursor: string) => void }) {
  const { t } = useLanguage();
  return <div className="rp-live-pagination">
    <p className="rp-muted">{t("{0} shown", [page.items.length])}{page.total === undefined ? "" : t(" · {0} matching", [page.total])}</p>
    <div className="rp-actions">
      <button type="button" className="rp-btn rp-outline" disabled={!page.previousCursor} onClick={() => { if (page.previousCursor) move(page.previousCursor); }}>{t("Previous")}</button>
      <button type="button" className="rp-btn rp-outline" disabled={!page.nextCursor} onClick={() => { if (page.nextCursor) move(page.nextCursor); }}>{t("Next")}</button>
    </div>
  </div>;
}

export function FilterBar({ searchLabel = "Search records", filters, initial, apply, dateRange }: {
  searchLabel?: string;
  filters?: { name: "status" | "kind" | "horizon" | "category" | "brand"; label: string; options?: string[] }[];
  initial?: ReadQuery;
  apply: (query: ReadQuery) => void;
  dateRange?: boolean;
}) {
  const { t } = useLanguage();
  const [rangeError, setRangeError] = useState("");
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values: ReadQuery = { q: stringField(data, "q") };
    if (dateRange) {
      const from = stringField(data, "from");
      const to = stringField(data, "to");
      if (from && to && from > to) { setRangeError("The start date must be on or before the end date."); return; }
      values.from = from || undefined;
      values.to = to || undefined;
    }
    for (const control of filters ?? []) {
      const value = stringField(data, control.name);
      if (control.name === "horizon") values.horizon = value ? Number(value) : undefined;
      else values[control.name] = value || undefined;
    }
    setRangeError("");
    apply(values);
  }
  return <form className="rp-toolbar" onSubmit={filter} autoComplete="off">
    <label className="rp-field">{t(searchLabel)}<input type="search" name="q" maxLength={150} defaultValue={initial?.q} placeholder={t("Enter a search term…")} /></label>
    {filters?.map((control) => <label className="rp-field" key={control.name}>{t(control.label)}{control.options ? <select name={control.name} defaultValue={initial?.[control.name] ?? ""}>
      <option value="">{t("All")}</option>{control.options.map((option) => <option value={option} key={option}>{t(option)}</option>)}
    </select> : <input name={control.name} maxLength={120} defaultValue={initial?.[control.name] ?? ""} />}</label>)}
    {dateRange && <><TextField name="from" label={t("From date")} type="date" required={false} /><TextField name="to" label={t("To date")} type="date" required={false} /></>}
    <button type="submit" className="rp-btn rp-outline"><Glyph name="filter" size={16} /> {" " + t("Apply filters")}</button>
    {rangeError && <p role="alert" className="rp-inline-error">{t(rangeError)}</p>}
  </form>;
}

export function ResourceTable<R extends ListResource>({ resource, title, description, action, columns, rowKey, filters, query, searchable = true, dateRange, className, pollMs }: {
  resource: R;
  title: string;
  description?: string;
  action?: ReactNode;
  columns: Column<Row<R>>[];
  rowKey: (row: Row<R>) => string;
  filters?: Parameters<typeof FilterBar>[0]["filters"];
  query?: ReadQuery;
  className?: string;
  searchable?: boolean;
  dateRange?: boolean;
  pollMs?: number;
}) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<ReadQuery>({});
  const [cursor, setCursor] = useState<string>();
  const { result, retry } = useRead(resource, { ...query, ...filter, cursor, limit: pageSize }, true, pollMs);
  const page = result.status === "ready" ? result.data as CursorPage<Row<R>> : undefined;
  return <Panel title={title} description={description} action={action} className={className}>
    {searchable && <FilterBar filters={filters} initial={query} dateRange={dateRange} apply={(value) => { setFilter(value); setCursor(undefined); }} />}
    {page ? <><DataTable label={title} items={page.items} columns={columns} rowKey={rowKey} /><PageControls page={page} move={setCursor} /></>
      : <><RemoteState loading={result.status === "loading"} error={result.status === "error" ? result.error : undefined} retry={retry} />
        {result.status === "error" && cursor && <button type="button" className="rp-btn rp-outline" onClick={() => setCursor(undefined)}>{t("Return to first page")}</button>}</>}
  </Panel>;
}

export function LabelStatus({ value }: { value: string }) {
  const status = value.toLowerCase();
  const tone = ["active", "in stock", "received", "confirmed", "ready", "on time"].includes(status) ? "green"
    : ["urgent", "out of stock", "high", "cancelled", "late", "expired"].includes(status) ? "red"
      : ["low stock", "overstock", "pending confirmation", "partially received", "soon", "medium"].includes(status) ? "amber" : "neutral";
  return <Tag tone={tone}>{value}</Tag>;
}

export const stringField = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
export const numericField = (data: FormData, name: string) => Number(stringField(data, name));

export function FormModal({ title, description, submitLabel, close, save, children, ready = true }: {
  title: string;
  description?: string;
  submitLabel: string;
  close: () => void;
  save: (fields: FormData) => Promise<boolean>;
  children: ReactNode;
  ready?: boolean;
}) {
  const { t } = useLanguage();
  const { saving } = useRetail();
  return <Modal title={title} description={description} onClose={() => { if (!saving) close(); }}>
    <form className="rp-stack" autoComplete="off" aria-busy={saving} onSubmit={async (event) => {
      event.preventDefault();
      if (ready && !saving && await save(new FormData(event.currentTarget))) close();
    }}>
      <fieldset disabled={saving} className="rp-live-fieldset">{children}</fieldset>
      <div className="rp-actions rp-form-actions"><button type="button" className="rp-btn rp-outline" onClick={close} disabled={saving}>{t("Cancel")}</button><button type="submit" className="rp-btn rp-primary" disabled={saving || !ready}>{saving ? t("Saving…") : t(submitLabel)}</button></div>
    </form>
  </Modal>;
}

export function TextField({ label, name, value, required = true, type = "text" }: { label: string; name: string; value?: string; required?: boolean; type?: string }) {
  const { t } = useLanguage();
  return <label className="rp-field">{t(label)}<input name={name} type={type} defaultValue={value} required={required} maxLength={240} /></label>;
}

export function AmountField({ label, name, value, min = 0, max, step = ".01", required = true }: { label: string; name: string; value?: number; min?: number; max?: number; step?: string; required?: boolean }) {
  const { t } = useLanguage();
  return <label className="rp-field">{t(label)}<input type="number" min={min} max={max} step={step} name={name} inputMode="decimal" defaultValue={value} required={required} /></label>;
}

export function RecordPicker({ resource, name, label, existing, onPick }: {
  resource: "productOptions" | "supplierOptions";
  name: string;
  label: string;
  existing?: { id: string; label: string };
  onPick?: (id: string) => void;
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [selection, setSelection] = useState(existing);
  const { result, retry } = useRead(resource, { q: query, cursor, limit: 15 });
  const options = result.status === "ready" ? result.data.items : [];
  return <div className="rp-stack">
    <div className="rp-live-picker">
      <label className="rp-field">{t("{0} search", [t(label)])}<input type="search" value={text} onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); setCursor(undefined); setQuery(text.trim()); } }} placeholder={t("Enter name or code…")} /></label>
      <button className="rp-btn rp-outline" type="button" onClick={() => { setCursor(undefined); setQuery(text.trim()); }}>{t("Find")}</button>
    </div>
    {result.status === "error" && <RemoteState error={result.error} retry={retry} />}
    <label className="rp-field">{t(label)}
      <select required value={selection?.id ?? ""} name={name} onChange={(event) => {
        const next = options.find(({ id }) => id === event.target.value);
        setSelection(next);
        onPick?.(next?.id ?? "");
      }}>
        <option value="">{result.status === "loading" ? t("Loading options…") : t("Select a record")}</option>
        {selection && !options.some((item) => item.id === selection.id) && <option value={selection.id}>{selection.label}</option>}
        {options.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
      </select>
    </label>
    {result.status === "ready" && (result.data.previousCursor || result.data.nextCursor) && <PageControls page={result.data} move={setCursor} />}
  </div>;
}
