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
  onPhoto,
}: {
  /** "the invoice", "eggs": used in button text. */
  what: string;
  samples: Sample[];
  selected?: string | null;
  busy?: boolean;
  /** Own photos are read by the real model: send the (shrunk) picture with the ref. */
  cameraAi?: boolean;
  onPhoto: (ref: string, dataUri?: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const take = async (input: HTMLInputElement | null) => {
    const file = input?.files?.[0];
    if (input) input.value = "";
    if (!file) return;
    const ref = keepTakenPhoto(file);
    onPhoto(ref, cameraAi ? ((await shrinkPhoto(file)) ?? undefined) : undefined);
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
      <p className="note">
        <Icon name="info" size={14} />
        {cameraAi
          ? "Your own photo is sent to the AI (ILMU), shrunk, to be read like the samples."
          : <Text>{"Optional evidence photo. It stays on this device. Inspect and confirm the goods by hand."}</Text>}
      </p>
      <input ref={camera} className="visually-hidden" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={(e) => void take(e.currentTarget)} />
      <input ref={gallery} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-hidden="true" onChange={(e) => void take(e.currentTarget)} />
    </div>
  );
}
