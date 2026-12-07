"use client";

import { useEffect, useState } from "react";
import { CheckStep, ConfirmStep, DoneStep, LabelsStep } from "./finish-steps";
import { GoodsStep, InvoiceStep } from "./start-steps";
import { StepNav } from "./parts";
import type { Act, ReceiveOp, ReceiveResult, StaffDelivery, Step } from "./types";

/** Where to pick up a Delivery: the first step with something left to do. */
function firstStep(d: StaffDelivery): Step {
  if (d.closed) return "done";
  if (d.lines.length === 0 || d.lines.some((l) => l.arrived === null)) return "invoice";
  if (!d.manual && d.goodsPhotos.length === 0 && d.lines.some((l) => !l.decided)) return "goods";
  if (d.lines.some((l) => !l.decided)) return "check";
  return "labels";
}

export type Run = (op: ReceiveOp) => Promise<Extract<ReceiveResult, { ok: true }> | null>;

/**
 * Receiving one Delivery (tickets 05–07, pic/02–03). The server keeps the Delivery as a Draft after
 * every step, so closing the screen and coming back starts where the person left off.
 */
export function ReceiveFlow({ initial, act }: { initial: StaffDelivery; act: Act }) {
  const [d, setD] = useState(initial);
  const [step, setStep] = useState<Step>(() => firstStep(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A fresh read from the server (router.refresh after a beacon) replaces what this page holds.
  useEffect(() => setD(initial), [initial]);

  const run: Run = async (op) => {
    setBusy(true);
    setError(null);
    try {
      const res = await act(d.key, op);
      if (res.ok) {
        setD(res.delivery);
        return res;
      }
      setError(res.error);
      return null;
    } catch {
      setError("Could not reach the shop's server. Check the connection and try again.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const shared = { d, run, busy, error };
  return (
    <main className="receive">
      <StepNav.Provider value={d.closed || step === "done" ? null : setStep}>
      {step === "invoice" && <InvoiceStep {...shared} next={() => setStep("goods")} />}
      {step === "goods" && <GoodsStep {...shared} next={() => setStep("check")} />}
      {step === "check" && <CheckStep {...shared} next={() => setStep("labels")} toGoods={() => setStep("goods")} toInvoice={() => setStep("invoice")} />}
      {step === "labels" && <LabelsStep {...shared} next={() => setStep("confirm")} toCheck={() => setStep("check")} />}
      {step === "confirm" && <ConfirmStep {...shared} next={() => setStep("done")} toLabels={() => setStep("labels")} />}
      {step === "done" && <DoneStep d={d} />}
      </StepNav.Provider>
    </main>
  );
}
