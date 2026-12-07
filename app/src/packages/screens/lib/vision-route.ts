import type { Photo, ReadHint, ReadResult, Vision, VisionTask } from "../../vision/index.js";

/** A photo the person took: its name is made in the browser (ui/receive/sample-photo). */
export const CAMERA_REF = /^camera-\d{1,15}\.jpg$/;
/** What a phone sends after shrinking its photo (about 100–300 kB); more is refused. Under the 1 MB Server Action limit. */
export const MAX_DATA_URI = 900_000;
/** The most own-camera photos one sample bakery sends to the model per hour (each costs API credit). */
export const CAMERA_READS_PER_HOUR = 120;

/**
 * Which Vision reads which photo in the demo store:
 * - sample photos (drawn, not real pictures) → the scripted mock, always;
 * - the person's own camera photo → the real model when one is set up (ILMU_API_KEY), at most
 *   CAMERA_READS_PER_HOUR per sandbox; else the mock, which reads it as unreadable (checked by hand).
 */
export function routedVision(samples: Vision, camera: Vision | null, clock: () => number = Date.now): Vision {
  const reads: number[] = [];
  return {
    async read<T extends VisionTask>(task: T, photo: Photo, hint?: ReadHint): Promise<ReadResult<T>> {
      if (!camera || !CAMERA_REF.test(photo.ref) || !photo.dataUri) return samples.read(task, { ref: photo.ref }, hint);
      const now = clock();
      while (reads.length && now - reads[0]! > 60 * 60_000) reads.shift();
      if (reads.length >= CAMERA_READS_PER_HOUR) return { ok: false, reason: "The demo's AI limit for this hour is used up: check it by hand" };
      reads.push(now);
      return camera.read(task, photo, hint);
    },
  };
}
