"use client";

import { useState } from "react";
import { Stepper } from "../stepper";

/** "Took N of M" (design 49): a − / + stepper from 0 to what was offered, sent with the form as `taken`. */
export function TookStepper({ offered, label, words }: { offered: number; label: string; words: string }) {
  const [taken, setTaken] = useState(offered);
  return (
    <div className="waste-took">
      <input type="hidden" name="taken" value={taken} />
      <Stepper value={taken} onChange={setTaken} label={label} changed={taken !== offered} max={offered} />
      <span className="strong">{words.replace("{n}", String(taken))}</span>
    </div>
  );
}
