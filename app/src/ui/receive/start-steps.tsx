"use client";

import { Text } from "../language";
import { useState } from "react";
import { Icon } from "../icons";
import { ProductPhoto } from "../product-photo";
import type { Run } from "./flow";
import { BackButton, ErrorLine, ReceiveHeader } from "./parts";
import { PhotoAnalysis } from "./photo-analysis";
import { PhotoPicker } from "./photo-picker";
import { PhotoView } from "./sample-photo";
import { GOODS_PHOTO_LIMIT, qty, type StaffDelivery } from "./types";

type StepProps = { d: StaffDelivery; run: Run; busy: boolean; error: string | null; next: () => void };

/** How long one goods photo may take before its items become manual cards (spec: 15 s). */
const AI_TIMEOUT_MS = 15_000;

/** Step 1 (pic/02 screens 1–2): invoice photo or skip, then invoice vs order with equal choice buttons. */
export function InvoiceStep({ d, run, busy, error, next }: StepProps) {
  const [retake, setRetake] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [newQty, setNewQty] = useState("");
  /** Line id → the number being typed in "Other…" (absent: the box is closed). */
  const [other, setOther] = useState<Record<number, string>>({});
  const expected = `${d.lines.length || "No"} line${d.lines.length === 1 ? "" : "s"}`;

  if (d.manual && !d.invoice.skipped) {
    return (
      <>
        <ReceiveHeader title={d.supplier} subtitle="Delivery note · manual count" step="invoice" />
        <div className="page">
          <ErrorLine error={error} />
          <div className="footer">
            <button type="button" className="btn primary receiving" disabled={busy} onClick={() => run({ kind: "skipInvoice" })}>
              <Text>{"Start manual count"}</Text> <Icon name="right" />
            </button>
          </div>
        </div>
      </>
    );
  }
  if ((d.lines.length === 0 && !d.invoice.skipped) || retake) {
    return (
      <>
        <ReceiveHeader title={d.supplier} subtitle="Delivery today · photo of the invoice" step="invoice" />
        <div className="page">
          {d.invoice.unreadable && (
            <section className="card amber" role="alert">
              <h2 className="heading with-icon">
                <Icon name="excl" size={18} /> Couldn&apos;t read that photo
              </h2>
              <p className="body-text" style={{ marginTop: 4 }}>
                Retake it with the whole page in view, or skip and start from what was ordered.
              </p>
            </section>
          )}
          <PhotoPicker
            what="invoice"
            samples={d.samples.invoice}
            selected={d.invoice.photoRef}
            busy={busy}
            cameraAi={d.cameraAi}
            onPhoto={async (ref, dataUri) => {
              if (await run({ kind: "readInvoice", photoRef: ref, dataUri })) setRetake(false);
            }}
          />
          <ErrorLine error={error} />
          <div className="footer">
            {busy && <p className="caption" style={{ textAlign: "center" }}>Reading the invoice…</p>}
            <button type="button" className="btn quiet" disabled={busy} onClick={async () => (await run({ kind: "skipInvoice" })) && setRetake(false)}>
              No invoice? Skip · use what was ordered
            </button>
          </div>
        </div>
      </>
    );
  }

  const choose = d.lines.filter((l) => l.choices.length > 0);
  const missing = d.lines.filter((l) => l.arrived === null);
  return (
    <>
      <ReceiveHeader
        title={d.manual ? "Count the delivery" : d.invoice.skipped ? "No invoice" : "Invoice read"}
        subtitle={`${d.supplier} · ${expected}`}
        step="invoice"
        right={
          d.manual ? null : <button type="button" className="chip-select line" onClick={() => setRetake(true)}>
            {d.invoice.skipped ? "Add photo" : "Retake"}
          </button>
        }
      />
      <div className="page">
        <section className="card">
          <table className="table">
            <thead>
              <tr>
                <th scope="col"><Text>{"Item"}</Text></th>
                <th scope="col">{d.manual ? "Arrived" : "Invoice"}</th>
                <th scope="col"><Text>{"Ordered"}</Text></th>
                <th scope="col">
                  <span className="visually-hidden"><Text>{"Remove"}</Text></span>
                </th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => {
                const differs = l.choices.length > 0;
                return (
                  <tr key={l.id}>
                    <td>
                      <span aria-hidden="true"><ProductPhoto name={l.ingredient} /> </span>
                      {l.ingredient}
                    </td>
                    <td className={differs && l.arrived === null ? "warn num" : "num"}>
                      {d.manual ? qty(l.arrived, l.unit) : l.invoiceQuantity === null ? "—" : qty(l.invoiceQuantity, l.unit)}
                      {!d.manual && differs && l.arrived === null && <span aria-label="differs from the order"> !</span>}
                    </td>
                    <td className="num" style={{ color: "var(--gray-600)" }}>{l.ordered === null ? "—" : qty(l.ordered, l.unit)}</td>
                    <td className="remove-cell">
                      {/* A line read wrongly (not on the truck, read twice) comes off; a decided one stays (handoff 11). */}
                      {!l.decided && (
                        <button
                          type="button"
                          className="icon-remove"
                          aria-label={`Remove ${l.ingredient}: not on this delivery`}
                          disabled={busy}
                          onClick={() => run({ kind: "removeLine", lineId: l.id })}
                        >
                          <Icon name="x" size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!adding ? (
            <button type="button" className="btn quiet text-btn" style={{ marginTop: 4 }} onClick={() => setAdding(true)}>
              <Icon name="plus" /> <Text>{d.manual ? "Add another item" : "Add item not on the invoice"}</Text>
            </button>
          ) : (
            <form
              style={{ display: "grid", gap: 8, marginTop: 8 }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (await run({ kind: "addItem", ingredient: newItem, quantity: Number(newQty) })) {
                  setAdding(false);
                  setNewItem("");
                  setNewQty("");
                }
              }}
            >
              <label className="caption" htmlFor="add-item"><Text>{"Item"}</Text></label>
              <select id="add-item" className="field" value={newItem} onChange={(e) => setNewItem(e.target.value)} required>
                <option value="" disabled>
                  <Text>{"Pick an item"}</Text>
                </option>
                {d.addable.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <label className="caption" htmlFor="add-qty"><Text>{"How many arrived?"}</Text></label>
              <input id="add-qty" className="field" inputMode="decimal" value={newQty} onChange={(e) => setNewQty(e.target.value)} required />
              <div className="pair">
                <button type="button" className="btn sm" onClick={() => setAdding(false)}>
                  <Text>{"Cancel"}</Text>
                </button>
                <button type="submit" className="btn primary sm" disabled={busy || !newItem || !(Number(newQty) > 0)}>
                  <Text>{"Add"}</Text>
                </button>
              </div>
            </form>
          )}
        </section>

        {choose.map((l) => {
          const typedIn = l.arrived !== null && !l.choices.includes(l.arrived);
          const typing = other[l.id];
          return (
            <section key={l.id} className="card amber" aria-label={`${l.ingredient} differs`}>
              <h2 className="heading with-icon">
                <Icon name="excl" size={18} />
                {l.ingredient}: {d.manual ? "" : `invoice ${l.invoiceQuantity === null ? "unclear" : qty(l.invoiceQuantity, l.unit)} · `} ordered {qty(l.ordered, l.unit)}
              </h2>
              <div className="card-btns">
                {l.choices.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={l.arrived === c ? "btn primary" : "btn"}
                    aria-pressed={l.arrived === c}
                    disabled={busy}
                    onClick={() => {
                      setOther(({ [l.id]: _, ...rest }) => rest);
                      void run({ kind: "chooseArrived", lineId: l.id, arrived: c });
                    }}
                  >
                    <Text values={{ quantity: qty(c, l.unit) }}>{"{quantity} arrived"}</Text>
                  </button>
                ))}
              </div>
              {/* Neither number is right: type what was counted (handoff 11). */}
              {typing === undefined ? (
                <button
                  type="button"
                  className={typedIn ? "btn primary" : "btn quiet text-btn"}
                  aria-pressed={typedIn}
                  style={{ marginTop: 8 }}
                  disabled={busy}
                  onClick={() => setOther((o) => ({ ...o, [l.id]: typedIn ? String(l.arrived) : "" }))}
                >
                  <Text values={{ quantity: qty(l.arrived, l.unit) }}>{typedIn ? "{quantity} arrived · change" : d.manual ? "Other quantity" : "Other… neither is right"}</Text>
                </button>
              ) : (
                <form
                  className="pair"
                  style={{ marginTop: 8 }}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await run({ kind: "chooseArrived", lineId: l.id, arrived: Number(typing) })) setOther(({ [l.id]: _, ...rest }) => rest);
                  }}
                >
                  <label className="visually-hidden" htmlFor={`other-${l.id}`}>
                    <Text values={{ product: l.ingredient }}>{"How much {product} really arrived"}</Text>{l.unit && l.unit !== "pcs" ? ` (${l.unit})` : ""}
                  </label>
                  <input
                    id={`other-${l.id}`}
                    className="field"
                    inputMode="decimal"
                    autoFocus
                    placeholder={l.unit && l.unit !== "pcs" ? `What arrived, in ${l.unit}` : "How many arrived"}
                    value={typing}
                    onChange={(e) => setOther((o) => ({ ...o, [l.id]: e.target.value }))}
                  />
                  <button type="submit" className="btn primary sm" style={{ flex: "0 0 96px" }} disabled={busy || !(Number(typing) > 0)}>
                    <Text>{"Set"}</Text>
                  </button>
                </form>
              )}
            </section>
          );
        })}

        {d.invoice.unmatched.length > 0 && (
          <p className="note">
            <Icon name="info" size={14} />
            Not matched to a known item: {d.invoice.unmatched.join(", ")}. If it arrived, add it above.
          </p>
        )}
        {d.manual && (
          <p className="note">
            <Icon name="lock" size={14} />
            Check the pack size and remove any item that did not arrive.
          </p>
        )}
        <ErrorLine error={error} />
        <div className="footer">
          {missing.length > 0 && (
            <p className="caption" style={{ textAlign: "center" }}>
              <Text values={{ products: missing.map((m) => m.ingredient).join(", ") }}>{"Pick what arrived for {products} to continue"}</Text>
            </p>
          )}
          <button type="button" className="btn primary receiving" disabled={busy || missing.length > 0 || d.lines.length === 0} onClick={next}>
            <Text>{d.manual ? "Next · inspect packaging" : "Next · photograph goods"}</Text> <Icon name="right" />
          </button>
        </div>
      </div>
    </>
  );
}

/** Step 2a (pic/02 screen 3): photograph the goods and keep going while the AI checks. */
export function GoodsStep({ d, run, error, next }: StepProps) {
  const [checking, setChecking] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  async function photograph(ref: string, dataUri?: string) {
    if (d.manual) {
      await run({ kind: "photographGoods", photoRef: ref });
      return;
    }
    setChecking(true);
    setTimedOut(false);
    const late = new Promise<"late">((resolve) => setTimeout(() => resolve("late"), AI_TIMEOUT_MS));
    const outcome = await Promise.race([run({ kind: "photographGoods", photoRef: ref, dataUri }), late]);
    if (outcome === "late") setTimedOut(true);
    setChecking(false);
  }

  const badge = (l: StaffDelivery["lines"][number]) => {
    if (checking && l.aiState === "waiting") return <span className="state"><Icon name="clock" size={14} /> Checking…</span>;
    if (l.aiState === "ready") return <span className="state"><Icon name="check" size={14} /><Text>{"Ready"}</Text></span>;
    if (l.aiState === "failed" || timedOut) return <span className="state" style={{ color: "var(--amber)" }}><Icon name="excl" size={14} /><Text>{"Check yourself"}</Text></span>;
    return <span className="caption"><Text>{"Up next"}</Text></span>;
  };
  async function removePhoto(ref: string) {
    setChecking(true);
    await run({ kind: "removeGoodsPhoto", photoRef: ref });
    setChecking(false);
  }
  const room = GOODS_PHOTO_LIMIT - d.goodsPhotos.length;
  const found = d.lines.filter((l) => l.aiState === "ready").length;

  const sub = (l: StaffDelivery["lines"][number]) =>
    l.aiState === "ready" ? "result ready" : l.aiState === "failed" ? "not found in the photos" : timedOut ? "the check took too long" : "no photo yet";

  return (
    <>
      <ReceiveHeader title={d.manual ? "Inspect packaging" : "Photograph goods"} subtitle={d.manual ? "Check seals, damage and product condition" : "Photograph all the goods · up to 5 photos"} step="goods" />
      <div className="page">
        {checking && (
          <div className="checking" role="status">
            <b><Text>{"Checking the photo…"}</Text></b>
            Keep going: count or weigh the goods while you wait.
          </div>
        )}
        <ul className="card list" aria-label="Items on this delivery">
          {d.lines.map((l) => (
            <li key={l.id} className="row-item">
              <div className="row-main">
                <span className="thumb sm" aria-hidden="true"><ProductPhoto name={l.ingredient} /></span>
                <span className="row-name">
                  <b>
                    {l.ingredient} · {qty(l.arrived, l.unit)}
                  </b>
                  <span className="caption" style={{ display: "block" }}>{d.manual ? "Check each selling pack" : sub(l)}</span>
                </span>
                {!d.manual && badge(l)}
              </div>
            </li>
          ))}
        </ul>
        {d.goodsPhotos.length > 0 && (
          <section className="goods-shots" aria-label="Photos taken">
            <p className="caption">
              <Text values={{ count: d.goodsPhotos.length, limit: GOODS_PHOTO_LIMIT }}>{"Photos {count} of {limit}"}</Text>
              {!d.manual && <> · <Text values={{ found, total: d.lines.length }}>{"{found} of {total} items found"}</Text></>}
            </p>
            <ul>
              {d.goodsPhotos.map((ref, i) => (
                <li key={ref} className="shot">
                  <PhotoView photoRef={ref} />
                  <button type="button" className="shot-remove" disabled={checking} onClick={() => void removePhoto(ref)} aria-label={`Remove photo ${i + 1}`}>
                    <Icon name="x" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!checking && <PhotoAnalysis readings={d.photoReadings} />}
        {room > 0
          ? <PhotoPicker what="goods" samples={d.samples.goods} selected={d.goodsPhotos.at(-1) ?? null} busy={checking} cameraAi={d.cameraAi} room={room} onPhoto={photograph} />
          : <p className="note"><Icon name="info" size={14} /><Text>{"5 photos is the most. Remove one to add another."}</Text></p>}
        {d.manual && (
          <p className="note">
            <Icon name="info" size={14} />
            Photos are optional. Set aside damaged packs and check the expiry labels.
          </p>
        )}
        <ErrorLine error={error} />
        <div className="footer">
          {!d.manual && d.goodsPhotos.length === 0 && !timedOut && (
            <button type="button" className="btn quiet" onClick={next}>
              Skip photos
            </button>
          )}
          <div className="step-buttons">
            <BackButton step="goods" />
            <button type="button" className="btn primary receiving" disabled={!d.manual && (checking || (d.goodsPhotos.length === 0 && !timedOut))} onClick={next}>
              <Text>{"Next · check each item"}</Text> <Icon name="right" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
