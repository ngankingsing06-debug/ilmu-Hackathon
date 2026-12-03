"use client";

import { useLanguage } from "./i18n";
import { useState } from "react";
import type { ReadResult } from "../../retail/contracts";
import { useRead, useRetail } from "../../retail/live-state";
import { FormModal, RecordPicker, RemoteState, ResourceTable, stringField, useAllowed, useDisplay } from "./live-controls";
import { Empty, Glyph, Modal, Panel, Tag } from "./view";

type Connection = ReadResult<"integrations">["connections"][number];
type Mapping = ReadResult<"productMappings">["items"][number];
type Run = ReadResult<"syncRuns">["items"][number];
const connectionLabels: Record<Connection["kind"], string> = {
  pos: "External point of sale", database: "Business database", "supplier-communication": "Supplier communication",
  payment: "Supplier payments", logistics: "Logistics",
};
const statuses = { connected: "Connected", "not-connected": "Not connected", syncing: "Syncing", error: "Needs attention" };
export const salesTabs = [{ id: "transactions", label: "Transactions" }, { id: "products", label: "By product" }, { id: "categories", label: "By category" }, { id: "integration", label: "POS integration" }];

export function ConnectionNotice({ sample = false }: { sample?: boolean }) {
  const { t } = useLanguage();
  return <div className="rp-source-banner">
    <span className="rp-tile"><Glyph name="layers" /></span>
    <div><strong>{sample ? t("Sample sales records") : t("Sales from your existing POS")}</strong>
      <p>{sample ? t("External connections are unavailable in this sample. CSV imports stay in this session.") : t("Keep using your existing POS for checkout. Importing its CSV export takes the sold units off stock, once per receipt line.")}</p></div>
  </div>;
}

export function ConnectionsLive({ salesOnly = false, automationOnly = false }: { salesOnly?: boolean; automationOnly?: boolean }) {
  const { t, locale } = useLanguage();
  const { session, submit, saving } = useRetail();
  const canView = session.actions.includes("viewIntegrations");
  const canSync = useAllowed("syncSales");
  const canMap = useAllowed("saveProductMapping");
  const [mapping, setMapping] = useState<Mapping>();
  const [run, setRun] = useState<Run>();
  const info = useRead("integrations", {}, canView);
  const { money, date, quantity } = useDisplay();
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone });
  const time = (value: string | null) => value ? stamp.format(new Date(value)) : "—";
  const details = info.result.status === "ready" ? info.result.data : undefined;
  const { connections = [], stockSource, automation } = details ?? {};
  const kinds: Connection["kind"][] = salesOnly ? ["pos", "database"] : ["pos", "database", "supplier-communication", "payment", "logistics"];
  if (automationOnly) return <Panel title={t("Agent authorization")} description={t("Authorization is managed by the connected service.")}>
    {canView && info.result.status !== "ready" ? <RemoteState loading={info.result.status === "loading"} error={info.result.status === "error" ? info.result.error : undefined} retry={info.retry} /> : automation ? <dl className="rp-definition">
      <div><dt>{t("Status")}</dt><dd>{t(automation.state)}</dd></div>
      <div><dt>{t("Authorized actions")}</dt><dd>{automation.scopes.join(", ") || t("None")}</dd></div>
      <div><dt>{t("Spending cap")}</dt><dd>{money(automation.spendingLimit)}</dd></div>
      <div><dt>{t("Owner approval")}</dt><dd>{automation.ownerApprovalRequired ? t("Required") : t("See service policy")}</dd></div>
    </dl> : <Empty title={t("No authorization settings available")} description={t("An execution service must supply the policies and authorized actions.")} />}
  </Panel>;
  return <>
    {!canView ? <Panel title={t("Data connections")}><Empty title={t("Connection details unavailable")} description={t("Your session does not include integration access.")} /></Panel>
      : !details ? <Panel title={t("Connection status")}><RemoteState loading={info.result.status === "loading"} error={info.result.status === "error" ? info.result.error : undefined} retry={info.retry} /></Panel>
      : <Panel title={t("Data connections")} description={stockSource === "business-database" ? t("Stock source: business database") : stockSource === "stockvia" ? t("Stock source: Stockvia ledger") : t("Stock source has not been reported")}>
      <ul className="rp-connection-list">{kinds.flatMap((kind) => {
        const matches = connections.filter((connection) => connection.kind === kind);
        return matches.length ? matches.map((connection) => <li key={connection.id}>
          <span className="rp-tile"><Glyph name={kind === "pos" ? "receipt" : "layers"} /></span>
          <div><strong>{connection.name}</strong><p>{t(connectionLabels[kind])} · {connection.access === "read-write" ? t("Read and write") : connection.access === "read" ? t("Read access") : t("No access")}</p>
            <small>{t("Last successful sync") + " "}{time(connection.lastSuccessfulSync)}</small>{connection.error && <p className="rp-negative">{t(connection.error)}</p>}</div>
          <Tag tone={connection.status === "connected" ? "green" : connection.status === "error" ? "red" : "neutral"}>{statuses[connection.status]}</Tag>
          {kind === "pos" && canSync && connection.status === "connected" && <button type="button" className="rp-btn rp-outline" disabled={saving} onClick={() => { void submit("syncSales", { connectionId: connection.id }, "Sync request accepted. Check the run history for the result."); }}>{t("Request sales sync")}</button>}
        </li>) : [<li key={kind}><span className="rp-tile"><Glyph name="link" /></span><strong>{t(connectionLabels[kind])}</strong><Tag>{t("Not configured")}</Tag></li>];
      })}</ul>
    </Panel>}
    {session.actions.includes("viewSyncRuns") && <ResourceTable resource="syncRuns" title={t("Synchronization and import history")} rowKey={(row) => row.id} searchable={false} pollMs={30_000} columns={[
      { label: "Source", render: (row) => row.kind === "csv" ? t("CSV import") : t(connectionLabels[row.kind]) },
      { label: "Started", render: (row) => time(row.startedAt) },
      { label: "State", render: (row) => <Tag tone={row.state === "complete" ? "green" : row.state === "failed" ? "red" : "blue"}>{row.state}</Tag> },
      { label: "Imported", render: (row) => row.imported ?? "—" }, { label: "Duplicates", render: (row) => row.duplicates ?? "—" },
      { label: "Unmapped", render: (row) => row.unmapped ?? "—" }, { label: "Detail", render: (row) => <button type="button" className="rp-btn rp-outline" onClick={() => setRun(row)}>{t("Review import result")}<span className="rp-sr-only"> {row.id}</span></button> },
    ]} />}
    {salesOnly && session.actions.includes("viewProductMappings") && <div id="rp-pos-mappings"><ResourceTable resource="productMappings" title={t("POS product mapping")} description={t("Review how external items resolve to catalog SKUs.")} rowKey={(row) => row.id} columns={[
      { label: "External item", render: (row) => row.externalName }, { label: "External code", render: (row) => row.externalCode },
      { label: "Catalog item", render: (row) => row.productName ?? <Tag tone="amber">{t("Unmapped")}</Tag> },
      ...(canMap ? [{ label: "Mapping", render: (row: Mapping) => <button type="button" className="rp-btn rp-outline" onClick={() => setMapping(row)}>{t("Review mapping")}</button> }] : []),
    ]} /></div>}
    {run && <Modal title={t("Review import result")} description={run.id} onClose={() => setRun(undefined)}>
      <div className="rp-stack">
        <div><Tag>{run.state}</Tag>{run.detail && <p>{run.detail}</p>}</div>
        <dl className="rp-definition">
          <div><dt>{t("Finished")}</dt><dd>{time(run.finishedAt)}</dd></div>
          <div><dt>{t("Imported")}</dt><dd>{quantity(run.imported)}</dd></div>
          <div><dt>{t("Duplicates")}</dt><dd>{quantity(run.duplicates)}</dd></div>
          <div><dt>{t("Unmapped")}</dt><dd>{quantity(run.unmapped)}</dd></div>
          <div><dt>{t("Skipped records")}</dt><dd>{quantity(run.diagnostics?.skipped)}</dd></div>
          <div><dt>{t("Changed receipts")}</dt><dd>{quantity(run.diagnostics?.changed)}</dd></div>
          <div><dt>{t("Sales data coverage")}</dt><dd>{run.diagnostics?.coverage ? `${date(run.diagnostics.coverage.from)} – ${date(run.diagnostics.coverage.to)}` : "—"}</dd></div>
        </dl>
        {!!run.diagnostics?.issues?.length && <ul>{run.diagnostics.issues.map((issue, index) => <li key={index}>
          {[issue.row && t("CSV row {0}", [issue.row]), issue.item, issue.reason].filter(Boolean).join(" · ")}
        </li>)}</ul>}
        {!run.diagnostics && <p className="rp-muted">{t("Detailed import diagnostics were not supplied.")}</p>}
        {salesOnly && !!run.unmapped && session.actions.includes("viewProductMappings") && <button type="button" className="rp-btn rp-primary" onClick={() => {
          setRun(undefined);
          requestAnimationFrame(() => {
            const mappings = document.getElementById("rp-pos-mappings");
            mappings?.scrollIntoView({ block: "start" });
            mappings?.querySelector("input")?.focus({ preventScroll: true });
          });
        }}>{t("Review product mappings")}</button>}
      </div>
    </Modal>}
    {mapping && <FormModal title={t("Map {0}", [mapping.externalName])} submitLabel={t("Save mapping")} close={() => setMapping(undefined)}
      save={async (fields) => !!await submit("saveProductMapping", { id: mapping.id, version: mapping.version, productId: stringField(fields, "product") }, "Product mapping saved.")}>
      <RecordPicker name="product" label={t("Catalog product")} resource="productOptions" existing={mapping.productId ? { id: mapping.productId, label: mapping.productName ?? mapping.productId } : undefined} />
    </FormModal>}
  </>;
}
