import type { ConditionReading, ExpiryReading, Photo, ReadHint, ReadResult, Vision, VisionTask } from "../../vision/index.js";

/**
 * A Vision that remembers the condition readings it gave, by photo ref. delivery_lines keeps the
 * AI's status and words but not its count of bad pieces, which the item card needs to pre-fill a
 * rejection (pic/03 "Reject 2"). Backend gap in the handoff: store the AI's defective count.
 */
export interface VisionMemory extends Vision {
  condition(ref: string): ConditionReading | undefined;
  /** The last label reading of a photo. Backend gap: delivery_lines keeps the date, not `dateTextSeen`. */
  expiry(ref: string): ExpiryReading | undefined;
}

export function rememberingVision(inner: Vision): VisionMemory {
  const seen = new Map<string, ConditionReading>();
  const labels = new Map<string, ExpiryReading>();
  return {
    async read<T extends VisionTask>(task: T, photo: Photo, hint?: ReadHint): Promise<ReadResult<T>> {
      // A goods photo asked about again without its picture (another photo was taken off, the rest are
      // applied again) answers from memory: no second call to the model (2026-12-08).
      const known = task === "condition" && !photo.dataUri ? seen.get(photo.ref) : undefined;
      if (known) return { ok: true, reading: known } as ReadResult<T>;
      const result = await inner.read(task, photo, hint);
      if (task === "condition" && result.ok) seen.set(photo.ref, result.reading as ConditionReading);
      if (task === "expiry" && result.ok) labels.set(photo.ref, result.reading as ExpiryReading);
      return result;
    },
    condition: (ref) => seen.get(ref),
    expiry: (ref) => labels.get(ref),
  };
}
