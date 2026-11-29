import type { Photo, ReadResult, Vision } from "./index.js";
import { parseReading, type VisionTask } from "./lib/readings.js";

/**
 * A Vision that answers from a script: photo ref → the reply the model "gave" (an object in the
 * model's snake_case shape, or a raw string to imitate a bad reply). Replies go through the same
 * parser as real ones.
 */
export function mockVision(script: Record<string, unknown>): Vision {
  return {
    async read<T extends VisionTask>(task: T, photo: Photo): Promise<ReadResult<T>> {
      const reply = script[photo.ref];
      if (reply === undefined) return { ok: false, reason: `no scripted reply for photo ${photo.ref}` };
      const reading = parseReading(task, typeof reply === "string" ? reply : JSON.stringify(reply));
      return reading ? { ok: true, reading } : { ok: false, reason: "the reply could not be understood" };
    },
  };
}
