"use client";

import { Text } from "../language";
import { useRef } from "react";
import { Icon } from "../icons";
import { keepTakenPhoto, PhotoView, shrinkPhoto } from "./sample-photo";

type Sample = { ref: string; label: string };

/**
 * How a photo gets in (pic/02 screen 1, pic/07 screen 2): the phone's own camera or gallery
 * (native file inputs, which work on every phone), or in the demo a sample photo.
 */
export function PhotoPicker({
  what,
  samples,
  selected,
  busy,
  cameraAi = false,
  room = 1,
  onPhoto,
}: {
  /** "the invoice", "eggs": used in button text. */
  what: string;
  samples: Sample[];
  selected?: string | null;
  busy?: boolean;
  /** Own photos are read by the real model: send the (shrunk) picture with the ref. */
  cameraAi?: boolean;
  /** How many photos the Gallery may pick at once (goods: up to 5 per Delivery). */
  room?: number;
  onPhoto: (ref: string, dataUri?: string) => unknown;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const take = async (input: HTMLInputElement | null) => {
    const files = [...(input?.files ?? [])].slice(0, Math.max(1, room));
    if (input) input.value = "";
    // One at a time, in the order picked: each photo is checked before the next is sent.
    for (const file of files) {
      const ref = keepTakenPhoto(file);
      await onPhoto(ref, cameraAi ? ((await shrinkPhoto(file)) ?? undefined) : undefined);
    }
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {samples.length > 0 && (
        <>
          <p className="caption">No {what} on your desk? Pick a sample photo.</p>
          <div className="samples">
            {samples.map((s) => (
              <button key={s.ref} type="button" className="sample" aria-pressed={selected === s.ref} disabled={busy} onClick={() => onPhoto(s.ref)}>
                <span className="shot">
                  <PhotoView photoRef={s.ref} />
                </span>
                <span className="caption">{s.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="pair">
        <button type="button" className="btn sm" disabled={busy} onClick={() => camera.current?.click()}>
          <Icon name="camera" /> <Text>{"Camera"}</Text>
        </button>
        <button type="button" className="btn sm" disabled={busy} onClick={() => gallery.current?.click()}>
          <Icon name="image" /> <Text>{"Gallery"}</Text>
        </button>
      </div>
      <input ref={camera} className="visually-hidden" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={(e) => void take(e.currentTarget)} />
      <input ref={gallery} className="visually-hidden" type="file" accept="image/*" multiple={room > 1} tabIndex={-1} aria-hidden="true" onChange={(e) => void take(e.currentTarget)} />
    </div>
  );
}
