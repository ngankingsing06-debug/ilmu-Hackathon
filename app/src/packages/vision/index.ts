/**
 * Reading photos. One interface, `Vision.read(task, photo)`, for three tasks: a supplier
 * `invoice`, the `condition` of delivered ingredients, and an `expiry` label.
 * A reading is either validated or refused (`ok: false`): callers never see half-parsed output,
 * and a refusal means "a person must look" (Needs Inspection).
 *
 * Adapters: `mock.ts` (scripted replies, for tests and the demo) and `ilmu.ts` (the ILMU API).
 */
import type { Reading, VisionTask } from "./lib/readings.js";

export { parseReading } from "./lib/readings.js";
export type { ConditionReading, ExpiryReading, InvoiceReading, Reading, VisionTask } from "./lib/readings.js";

/** A photo taken by Staff. `ref` names it in storage; `dataUri` carries the image for the model. */
export interface Photo {
  ref: string;
  dataUri?: string;
}

export type ReadResult<T extends VisionTask> = { ok: true; reading: Reading<T> } | { ok: false; reason: string };

/** What the caller already knows about the photo. `expect`: the names on the Delivery, so the model answers in them. */
export interface ReadHint {
  expect?: string[];
}

export interface Vision {
  read<T extends VisionTask>(task: T, photo: Photo, hint?: ReadHint): Promise<ReadResult<T>>;
}
