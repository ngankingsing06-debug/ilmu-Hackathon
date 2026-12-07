"use client";

import { Text } from "../language";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "../icons";
import { Stepper } from "../stepper";
import { dayLabel } from "../thumbs";
import { ProductPhoto } from "../product-photo";
import { UndoBar } from "../undo-bar";
import { useUndoable } from "../use-undoable";
import type { Run } from "./flow";
import { BackButton, ErrorLine, Lightbox, ReceiveHeader } from "./parts";
import { PhotoAnalysis } from "./photo-analysis";
import { PhotoPicker } from "./photo-picker";
import { PhotoView } from "./sample-photo";
import { qty, type ReturnMethod, type StaffDelivery, type StaffDeliveryLine } from "./types";

type StepProps = { d: StaffDelivery; run: Run; busy: boolean; error: string | null; next: () => void };

const stepOf = (unit: string) => (unit === "pcs" || !unit ? 1 : 0.5);

/** Step 2b (pic/03 screens 1–2): the AI suggests, Staff decide each item; 6 s Undo; Spot Check. */
export function CheckStep({ d, run, error, next, toGoods, toInvoice }: StepProps & { toGoods: () => void; toInvoice: () => void }) {
  const [editing, setEditing] = useState<Set<number>>(new Set());
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const [counting, setCounting] = useState<Record<number, number>>({});
  const [zoom, setZoom] = useState<StaffDeliveryLine | null>(null);
  const { pending, saving, start, undo } = useUndoable(
    async (v: { lineId: number; rejected: number }) => {
      await run({ kind: "decide", lineId: v.lineId, rejected: v.rejected });
      return null; // run shows its own error
    },
    {
      beacon: (v) => ({ kind: "receive", key: d.key, op: { kind: "decide", lineId: v.lineId, rejected: v.rejected } }),
      onBeaconSettled: () => void run({ kind: "open" }),
    },
  );
  const photo = d.goodsPhotos.at(-1) ?? null;

  const decide = (l: StaffDeliveryLine, rejected: number) => {
    setEditing((s) => new Set([...s].filter((id) => id !== l.id)));
    setCounting(({ [l.id]: _, ...rest }) => rest);
    start({ lineId: l.id, rejected });
  };

  const left = d.lines.filter((l) => !l.decided && pending?.lineId !== l.id).length;

  return (
    <>
      <ReceiveHeader title="Check each item" subtitle={left === 0 ? "All decided" : d.manual ? "Manual inspection · confirm sellable packs" : "Accept or reject each item"} step="check" />
      <div className="page">
        <PhotoAnalysis readings={d.photoReadings} />
        {d.lines.map((l) => {
          const p = pending?.lineId === l.id ? pending : null;
          if ((l.decided && !editing.has(l.id)) || p) {
            const rejected = p ? p.rejected : l.decided!.rejected;
            const kept = (l.arrived ?? 0) - rejected;
            return (
              <div key={l.id} className="done-row">
                <span aria-hidden="true"><ProductPhoto name={l.ingredient} /></span>
                <b>{l.ingredient}</b>
                {rejected > 0 ? (
                  <span>
                    <span className="bad"><Text>{"Rejected"}</Text> {qty(rejected, l.unit)}</span> · kept {qty(kept, l.unit)}
                  </span>
                ) : (
                  <span><Text>{"Accepted"}</Text> {qty(kept, l.unit)}</span>
                )}
                <button type="button" className="btn quiet text-btn" disabled={!!p} onClick={() => setEditing((s) => new Set(s).add(l.id))}>
                  <Text>{"Change"}</Text>
                </button>
              </div>
            );
          }
          return (
            <ItemCard
              key={l.id}
              l={l}
              // The photo only on items the AI found in it: on the others it suggested they were photographed.
              photo={l.ai ? (l.ai.photo ?? photo) : null}
              manual={d.manual}
              opened={opened.has(l.id)}
              counting={counting[l.id]}
              onCount={(n) => setCounting((c) => ({ ...c, [l.id]: n }))}
              onOpen={() => setZoom(l)}
              onDecide={(rejected) => decide(l, rejected)}
              onRetake={toGoods}
              onFixArrived={toInvoice}
            />
          );
        })}
        <ErrorLine error={error} />
        <div className="footer">
          {pending && (
            <UndoBar
              text={(() => {
                const l = d.lines.find((x) => x.id === pending.lineId)!;
                return pending.rejected > 0 ? `Rejected ${qty(pending.rejected, l.unit)} ${l.ingredient.toLowerCase()}` : `Accepted ${l.ingredient.toLowerCase()}`;
              })()}
              onUndo={undo}
              saving={saving}
            />
          )}
          <p className="caption" style={{ textAlign: "center" }}>
            {left === 0 ? "Every item decided" : `${left} item${left > 1 ? "s" : ""} left to decide`}
          </p>
          <div className="step-buttons">
            <BackButton step="check" />
            <button type="button" className="btn primary receiving" disabled={left > 0 || pending !== null} onClick={next}>
              <Text>{"Next · expiry labels"}</Text> <Icon name="right" />
            </button>
          </div>
        </div>
      </div>
      {zoom && photo && (
        <Lightbox
          photoRef={zoom.ai?.photo ?? photo}
          caption={`${zoom.ingredient} · goods photo`}
          onClose={() => {
            setOpened((s) => new Set(s).add(zoom.id));
            setZoom(null);
          }}
        />
      )}
    </>
  );
}

function ItemCard({
  l,
  photo,
  manual,
  opened,
  counting,
  onCount,
  onOpen,
  onDecide,
  onRetake,
  onFixArrived,
}: {
  l: StaffDeliveryLine;
  photo: string | null;
  manual?: boolean;
  opened: boolean;
  counting: number | undefined;
  onCount: (n: number) => void;
  onOpen: () => void;
  onDecide: (rejected: number) => void;
  onRetake: () => void;
  onFixArrived: () => void;
}) {
  const kind = l.suggestion === "reject" || l.expiredOnArrival ? "bad" : l.suggestion === "accept" ? (l.spotCheck ? "spot" : "fresh") : "check";
  const arrived = l.arrived;
  if (arrived === null) {
    return (
      <section className="card amber item-card">
        <b>{l.ingredient}</b>
        <p className="body-text"><Text>{"How many arrived is not decided yet."}</Text></p>
        <button type="button" className="btn sm" onClick={onFixArrived}>
          {manual ? "Back to the delivery count" : "Back to the invoice"}
        </button>
      </section>
    );
  }
  const step = stepOf(l.unit);
  const aiBad = kind === "bad" && l.ai?.defective != null ? Math.min(arrived, l.ai.defective) : null;
  const wrongProduct = l.ai?.product === "wrong";
  const reject = Math.min(arrived, counting ?? (l.expiredOnArrival || wrongProduct ? arrived : aiBad ?? step));
  const locked = kind === "spot" && !opened;
  const cls = kind === "bad" ? "card spoiled item-card" : kind === "check" ? "card amber item-card" : "card white item-card";

  const tag =
    kind === "bad" ? (
      <span className="tag bad"><Icon name="x" size={14} /> <Text>{l.expiredOnArrival ? "Expired" : wrongProduct ? "Wrong product" : "Looks spoiled"}</Text></span>
    ) : kind === "check" ? (
      <span className="tag check"><Icon name="excl" size={14} /> <Text>{"Please check"}</Text></span>
    ) : kind === "spot" ? (
      <span className="tag plain"><Text>{"Spot check"}</Text></span>
    ) : (
      <span className="tag plain"><Icon name="check" size={14} /><Text>{"Looks fresh"}</Text></span>
    );

  const words = manual && !l.expiredOnArrival ? "Reject packs with broken seals, damage or other defects." :
    kind === "spot"
      ? "Open the photo before you decide."
      : l.expiredOnArrival
        ? `The label says ${l.expiryDate}, before today.`
        : l.ai
          ? l.ai.evidence
          : l.aiState === "failed"
            ? "Check and count this item yourself."
            : "Check and count this item yourself.";

  return (
    <section className={cls} aria-label={`${l.ingredient}: ${kind === "bad" ? "looks spoiled" : kind === "check" ? "please check" : kind === "spot" ? "spot check" : "looks fresh"}`}>
      <div className="card-head">
        <b style={{ fontSize: 16 }}>
          <span aria-hidden="true"><ProductPhoto name={l.ingredient} /> </span>
          {l.ingredient} · {qty(arrived, l.unit)}
        </b>
        {tag}
      </div>
      {photo && kind !== "fresh" && (
        <button type="button" className="photo" onClick={onOpen} aria-label={`Open the photo of ${l.ingredient}`}>
          <PhotoView photoRef={photo} />
          <span className="zoom" aria-hidden="true"><Icon name="zoom" /></span>
        </button>
      )}
      {kind === "bad" && l.ai && l.ai.defects.length > 0 && (
        <ol className="defects" aria-label="Damage found">
          {l.ai.defects.map((x, i) => (
            <li key={i}>
              <span className="n">{i + 1}</span>
              {x}
            </li>
          ))}
        </ol>
      )}
      {words && <p className="body-text" style={{ color: "var(--gray-600)" }}>{kind === "check" && l.ai ? `“${words}”` : <Text>{words}</Text>}</p>}
      {l.counted && (
        <p className={`count-line${l.counted.packs === arrived ? "" : " off"}`}>
          <Icon name={l.counted.packs === arrived ? "check" : "excl"} size={14} />
          {l.counted.cases && l.counted.perCase
            ? <Text values={{ count: l.counted.packs, cases: l.counted.cases, per: l.counted.perCase }}>{"In the photos: {count} ({cases} cases × {per})"}</Text>
            : <Text values={{ count: l.counted.packs }}>{"In the photos: {count}"}</Text>}
          {l.counted.packs !== arrived && <> · <Text values={{ expected: qty(arrived, l.unit) }}>{"expected {expected}"}</Text></>}
        </p>
      )}
      <div className="ai-line">
        {aiBad !== null && <span><Text values={{ count: qty(aiBad, l.unit) }}>{"{count} damaged"}</Text></span>}
        {!manual && counting === undefined && kind !== "spot" && (
          <button type="button" className="btn quiet text-btn" onClick={() => onCount(aiBad ?? step)}>
            {kind === "bad" ? "Change count" : "Reject some"}
          </button>
        )}
        {(!manual || photo) && <button type="button" className="btn quiet text-btn" onClick={onRetake}>
          {manual ? "Change photo" : "Add or remove photos"}
        </button>}
      </div>
      {counting !== undefined && (
        <div className="row-main">
          <span className="row-name"><Text>{"How many to reject?"}</Text></span>
          <Stepper label={`${l.ingredient} to reject`} value={reject} changed={false} step={step} max={arrived} onChange={onCount} />
        </div>
      )}
      {kind === "spot" && !opened && (
        <button type="button" className="btn primary" onClick={onOpen}>
          <Icon name="zoom" /> <Text>{"Open photo"}</Text>
        </button>
      )}
      <div className="card-btns">
        {kind === "bad" || counting !== undefined ? (
          <>
            <button type="button" className="btn danger" disabled={locked || reject <= 0} onClick={() => onDecide(reject)}>
              <Icon name="x" /> <Text>{"Reject"}</Text> {qty(reject, l.unit)}
              {reject < arrived && kind !== "bad" ? ` · keep ${qty(arrived - reject, l.unit)}` : ""}
            </button>
            <button type="button" className="btn" disabled={locked} onClick={() => onDecide(0)}>
              <Text>{"Accept all"}</Text> {qty(arrived, l.unit)}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" disabled={locked} onClick={() => onDecide(0)}>
              <Text>{"Accept all"}</Text> {qty(arrived, l.unit)}
            </button>
            <button type="button" className="btn danger" disabled={locked} onClick={() => onCount(step)}>
              <Text>{"Reject some"}</Text>
            </button>
          </>
        )}
      </div>
    </section>
  );
}

const addDays = (iso: string, n: number) => {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** Step 3 (pic/03 screen 3): expiry labels; unreadable → Today +3 / +7 / +30 or type it. */
export function LabelsStep({ d, run, busy, error, next, toCheck }: StepProps & { toCheck: () => void }) {
  const [noDate, setNoDate] = useState<Set<number>>(new Set());
  const [changing, setChanging] = useState<Set<number>>(new Set());
  const [unreadable, setUnreadable] = useState<Set<number>>(new Set());
  const [typed, setTyped] = useState<Record<number, string>>({});
  // Moulds, tools and boxes need no date (ticket real-shop/07): only perishables are asked.
  const lines = d.lines.filter((l) => l.needsExpiry !== false && (!l.decided || l.decided.accepted > 0));
  const resolved = (l: StaffDeliveryLine) => (l.expiryDate !== null && !changing.has(l.id)) || noDate.has(l.id);
  const blocked = lines.some((l) => l.expiredOnArrival || !l.decided);
  const open = lines.filter((l) => !resolved(l));

  const setDate = async (l: StaffDeliveryLine, date: string) => {
    if (await run({ kind: "setExpiry", lineId: l.id, date })) {
      setChanging((s) => new Set([...s].filter((id) => id !== l.id)));
      setUnreadable((s) => new Set([...s].filter((id) => id !== l.id)));
    }
  };

  const expiryForm = (l: StaffDeliveryLine) => (
    <form
      className="pair"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed[l.id]) void setDate(l, typed[l.id]!);
      }}
    >
      <label className="visually-hidden" htmlFor={`date-${l.id}`}><Text values={{ product: l.ingredient }}>{"Type the date for {product}"}</Text></label>
      <input id={`date-${l.id}`} className="field" type="date" value={typed[l.id] ?? ""} onChange={(e) => setTyped((t) => ({ ...t, [l.id]: e.target.value }))} />
      <button type="submit" className="btn sm" style={{ flex: "0 0 96px" }} disabled={busy || !typed[l.id]}>
        <Text>{"Set"}</Text>
      </button>
    </form>
  );

  return (
    <>
      <ReceiveHeader title="Expiry dates" subtitle={`${d.supplier} · ${lines.length} item${lines.length === 1 ? "" : "s"}`} step="labels" />
      <div className="page">
        {lines.map((l) => {
          if (l.expiredOnArrival || !l.decided) {
            return (
              <section key={l.id} className="card spoiled item-card" role="alert">
                <b>{l.ingredient}</b>
                <p className="body-text">
                  {l.expiredOnArrival ? `The date ${dayLabel(l.expiryDate!)} is before today. Reject it, or fix the date if it was read wrong.` : "Not decided yet."}
                </p>
                <button type="button" className="btn sm" onClick={toCheck}>
                  <Text>{"Decide again"}</Text>
                </button>
                {d.manual && l.expiredOnArrival && expiryForm(l)}
              </section>
            );
          }
          if (resolved(l)) {
            return (
              <div key={l.id} className="done-row">
                <span aria-hidden="true"><ProductPhoto name={l.ingredient} /></span>
                <b>{l.ingredient}</b>
                <span>
                  {noDate.has(l.id) ? "No date on it" : `Expires ${dayLabel(l.expiryDate!)}`}
                  {!noDate.has(l.id) && l.textSeen && <span className="caption text-seen">Text seen: {l.textSeen}</span>}
                </span>
                <button
                  type="button"
                  className="btn quiet text-btn"
                  onClick={() => {
                    setNoDate((s) => new Set([...s].filter((id) => id !== l.id)));
                    setChanging((s) => new Set(s).add(l.id));
                  }}
                >
                  <Text>{"Change"}</Text>
                </button>
              </div>
            );
          }
          const samples = d.samples.labels[l.ingredient] ?? [];
          return (
            <section key={l.id} className="card item-card" aria-label={`Expiry date of ${l.ingredient}`}>
              <b style={{ fontSize: 16 }}>
                <span aria-hidden="true"><ProductPhoto name={l.ingredient} /> </span>
                {l.ingredient} · {qty(l.decided.accepted, l.unit)}
              </b>
              {(samples.length > 0 || d.cameraAi) && (
                <PhotoPicker
                  what="label"
                  samples={samples}
                  busy={busy}
                  cameraAi={d.cameraAi}
                  onPhoto={async (ref, dataUri) => {
                    const res = await run({ kind: "readLabel", lineId: l.id, photoRef: ref, dataUri });
                    if (res && !res.legible) setUnreadable((s) => new Set(s).add(l.id));
                    if (res?.legible) setChanging((s) => new Set([...s].filter((id) => id !== l.id)));
                  }}
                />
              )}
              {unreadable.has(l.id) && (
                <p className="caption" role="status" style={{ color: "var(--amber)" }}>
                  Couldn&apos;t read the date. Pick or type it.
                </p>
              )}
              <p className="caption"><Text>{d.manual ? "Use the expiry printed on the pack." : samples.length ? "Or pick:" : "Pick the date on the pack:"}</Text></p>
              <div className="chips">
                {!d.manual && [3, 7, 30].map((n, i) => (
                  <button key={n} type="button" className="chip-select" disabled={busy} onClick={() => setDate(l, addDays(d.today, n))}>
                    {i === 0 ? "Today " : ""}+{n}
                  </button>
                ))}
                {!d.manual && <button type="button" className="chip-select" onClick={() => setNoDate((s) => new Set(s).add(l.id))}><Text>{"No date on it"}</Text>
                </button>}
              </div>
              {expiryForm(l)}
            </section>
          );
        })}
        <p className="note">
          <Icon name="info" size={14} />
          <Text>{"Near-expiry packs appear on the rotation list."}</Text>
        </p>
        <ErrorLine error={error} />
        <div className="footer">
          {open.length > 0 && !blocked && (
            <p className="caption" style={{ textAlign: "center" }}>
              {d.manual ? "Enter the expiry date for" : "Set a date or tap No date for"} {open.map((l) => l.ingredient).join(", ")}
            </p>
          )}
          <div className="step-buttons">
            <BackButton step="labels" />
            <button type="button" className="btn primary receiving" disabled={blocked || open.length > 0} onClick={next}>
              <Text>{"Next · confirm"}</Text> <Icon name="right" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/** Step 4 (pic/03 screen 4): arrived / accepted / rejected, what happens to each rejected item, close. */
export function ConfirmStep({ d, run, busy, error, next, toLabels }: StepProps & { toLabels: () => void }) {
  const [methods, setMethods] = useState<Record<number, ReturnMethod>>({});
  const rejected = d.lines.filter((l) => (l.decided?.rejected ?? 0) > 0);
  const missing = rejected.filter((l) => !methods[l.id]);

  return (
    <>
      <ReceiveHeader
        title="Checked"
        subtitle={d.supplier}
        step="confirm"
        right={
          <button type="button" className="chip-select line" onClick={toLabels}>
            <Text>{"Back"}</Text>
          </button>
        }
      />
      <div className="page">
        <section className="card">
          <table className="table">
            <thead>
              <tr>
                <th scope="col"><Text>{"Item"}</Text></th>
                <th scope="col"><Text>{"Arrived"}</Text></th>
                <th scope="col"><Text>{"Accepted"}</Text></th>
                <th scope="col"><Text>{"Rejected"}</Text></th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    <span aria-hidden="true"><ProductPhoto name={l.ingredient} /> </span>
                    {l.ingredient}
                  </td>
                  <td className="num" style={{ color: "var(--gray-600)" }}>{qty(l.arrived, l.unit)}</td>
                  <td className="num"><b>{qty(l.decided?.accepted ?? null, l.unit)}</b></td>
                  <td className={(l.decided?.rejected ?? 0) > 0 ? "num bad" : "num"}>{qty(l.decided?.rejected ?? null, l.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {rejected.length > 0 && (
          <>
            <h2 className="heading"><Text>{"Rejected items: what happens to each?"}</Text></h2>
            {rejected.map((l) => (
              <section key={l.id} className="card white item-card" aria-label={`${l.ingredient}: return method`}>
                <b>
                  <span aria-hidden="true"><ProductPhoto name={l.ingredient} /> </span>
                  {qty(l.decided!.rejected, l.unit)} {l.ingredient.toLowerCase()}
                </b>
                <div className="card-btns">
                  {(
                    [
                      ["driver", "Back to driver"],
                      ["later", "Claim later"],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      className={methods[l.id] === m ? "btn primary" : "btn"}
                      aria-pressed={methods[l.id] === m}
                      onClick={() => setMethods((s) => ({ ...s, [l.id]: m }))}
                    >
                      <Text>{label}</Text>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            <p className="note">
              <Icon name="info" size={14} />
              Claim later: the owner claims them from the supplier. Back to driver: hand them back now.
            </p>
          </>
        )}
        <ErrorLine error={error} />
        <div className="footer">
          {missing.length > 0 && (
            <p className="caption" style={{ textAlign: "center" }}>
              Choose for {missing.map((l) => l.ingredient).join(", ")}
            </p>
          )}
          <div className="step-buttons">
            <BackButton step="confirm" />
            <button
              type="button"
              className="btn primary receiving"
              disabled={busy || missing.length > 0}
              onClick={async () => (await run({ kind: "close", returnMethods: methods })) && next()}
            >
              {busy ? "Saving…" : "Done"} <Icon name="check" stroke={2.4} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** After closing: what went into stock and the person's own operating time (US30). */
export function DoneStep({ d }: { d: StaffDelivery }) {
  return (
    <>
      <ReceiveHeader
        title="Delivery checked"
        // The time sits in the subtitle: as a chip beside the title it broke the title in two at 375 px (r4 nit 2).
        subtitle={d.operatingSeconds !== null ? `${d.supplier} · your time ${clock(d.operatingSeconds)}` : d.supplier}
        step="done"
      />
      <div className="page">
        <section className="card black">
          <h2 className="heading with-icon">
            <Icon name="check" size={18} /><Text>{"Into stock"}</Text>
          </h2>
          <ul className="list" style={{ marginTop: 8 }}>
            {d.lines.map((l) => (
              <li key={l.id} className="on-black-muted" style={{ padding: "4px 0" }}>
                {l.ingredient}: {qty(l.decided?.accepted ?? 0, l.unit)}
                {l.expiryDate ? ` · expires ${dayLabel(l.expiryDate)}` : ""}
                {(l.decided?.rejected ?? 0) > 0 ? ` · ${qty(l.decided!.rejected, l.unit)} ${d.returnMethods[l.id] === "driver" ? "back to driver" : "to claim"}` : ""}
              </li>
            ))}
          </ul>
        </section>
        <div className="footer">
          {/* After the last Delivery of the day there is no next one (r6 nit 9). */}
          {d.remaining > 0 ? (
            <>
              <Link href="/staff/receive" className="btn primary receiving">
                <Text>{"Next delivery"}</Text> <Icon name="right" />
              </Link>
              <Link href="/staff" className="btn">
                <Text>{"Back to today"}</Text>
              </Link>
            </>
          ) : (
            <Link href="/staff" className="btn primary receiving">
              <Text>{"Back to today"}</Text> <Icon name="right" />
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
