"use client";

import { useSyncExternalStore } from "react";

/**
 * The "photos" of the demo store (pic/07 screen 2). Sample refs are drawn here as SVG; a photo the
 * person took with their own camera stays in this browser (object URL) and only its ref goes to the
 * server, where the demo's mock Vision does not know it and reads it as unreadable.
 */
const taken = new Map<string, string>();
const listeners = new Set<() => void>();

/**
 * The picture the model reads: the photo shrunk to at most 1280 px as a JPEG (about 100–300 kB),
 * small enough for a phone connection and the server's limit. Null if the browser cannot draw it.
 */
export async function shrinkPhoto(file: File, maxSide = 1280): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    for (const quality of [0.75, 0.55, 0.4]) {
      const uri = canvas.toDataURL("image/jpeg", quality);
      if (uri.length < 850_000) return uri;
    }
    return null;
  } catch {
    return null;
  }
}

let lastTaken = 0;
export function keepTakenPhoto(file: File): string {
  // Several photos picked at once still get a ref each.
  lastTaken = Math.max(Date.now(), lastTaken + 1);
  const ref = `camera-${lastTaken}.jpg`;
  taken.set(ref, URL.createObjectURL(file));
  listeners.forEach((l) => l());
  return ref;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const fill = (v: string) => ({ fill: `var(${v})` });
const stroke = (v: string, w = 2) => ({ stroke: `var(${v})`, strokeWidth: w, fill: "none" });

function EggTray({ cracked, blurry }: { cracked: number[]; blurry?: boolean }) {
  return (
    <svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label={blurry ? "Blurry photo of an egg tray" : "Egg tray"}>
      <defs>
        <filter id="blur-eggs">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <rect width="120" height="120" style={fill("--sample-tray")} />
      <g filter={blurry ? "url(#blur-eggs)" : undefined}>
        {Array.from({ length: 25 }, (_, i) => {
          const x = 14 + (i % 5) * 23;
          const y = 14 + Math.floor(i / 5) * 23;
          return (
            <g key={i}>
              <ellipse cx={x} cy={y} rx="9.5" ry="10.5" style={fill("--sample-egg")} />
              <ellipse cx={x - 3} cy={y - 4} rx="3" ry="2.5" style={fill("--sample-paper")} opacity="0.6" />
              {cracked.includes(i) && <path d={`M${x - 6} ${y - 3} l4 3 l-2 3 l5 2 l3 -4`} style={stroke("--gray-800", 1.6)} />}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function Invoice({ title, line }: { title: string; line: string }) {
  return (
    <svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label={`Invoice from ${title}`}>
      <rect width="120" height="120" style={fill("--gray-800")} />
      <g transform="rotate(-3 60 60)">
        <rect x="22" y="10" width="76" height="100" rx="2" style={fill("--sample-paper")} />
        <text aria-hidden="true" x="30" y="24" fontSize="7" fontWeight="700" style={fill("--black")}>{title.toUpperCase()}</text>
        <text aria-hidden="true" x="30" y="34" fontSize="5" style={fill("--gray-600")}>INVOICE · 30/11/2026</text>
        {[46, 54, 62].map((y) => (
          <rect key={y} x="30" y={y} width={y === 46 ? 52 : 40} height="2.5" style={fill("--gray-400")} />
        ))}
        <text aria-hidden="true" x="30" y="80" fontSize="5.5" style={fill("--black")}>{line}</text>
        <rect x="30" y="92" width="34" height="2.5" style={fill("--gray-500")} />
      </g>
    </svg>
  );
}

function Cartons() {
  return (
    <svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Cream cartons">
      <rect width="120" height="120" style={fill("--gray-100")} />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const x = 10 + (i % 3) * 35;
        const y = 16 + Math.floor(i / 3) * 50;
        return (
          <g key={i}>
            <rect x={x} y={y} width="30" height="44" rx="3" style={fill("--sample-paper")} />
            <rect x={x} y={y + 14} width="30" height="14" style={fill("--sample-blue")} />
            <text aria-hidden="true" x={x + 4} y={y + 24} fontSize="6" fontWeight="700" style={fill("--white")}>CREAM</text>
          </g>
        );
      })}
    </svg>
  );
}

function Label() {
  return (
    <svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Cream carton label: EXP 06/12/26">
      <rect width="120" height="120" style={fill("--gray-800")} />
      <path d="M38 120V40l10-14h24l10 14v80z" style={fill("--sample-paper")} />
      <rect x="38" y="52" width="44" height="22" style={fill("--sample-blue")} />
      <text aria-hidden="true" x="44" y="66" fontSize="7.5" fontWeight="700" style={fill("--white")}>CREAM</text>
      <rect x="44" y="84" width="32" height="20" rx="2" style={fill("--white")} />
      <text aria-hidden="true" x="47" y="93" fontSize="5" fontWeight="700" style={fill("--black")}>EXP 06/12/26</text>
      <text aria-hidden="true" x="47" y="100" fontSize="4" style={fill("--gray-600")}>LOT 84471</text>
    </svg>
  );
}

function Unknown() {
  return (
    <svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Photo">
      <rect width="120" height="120" style={fill("--gray-100")} />
    </svg>
  );
}

const DRAWINGS: Record<string, () => React.ReactElement> = {
  "eggs-invoice.jpg": () => <Invoice title="Ladang Telur" line="Eggs grade A (10 trays)  300" />,
  "eggs-goods.jpg": () => <EggTray cracked={[1, 3, 7, 12, 18, 21]} />,
  "eggs-goods-blurry.jpg": () => <EggTray cracked={[]} blurry />,
  "cream-invoice.jpg": () => <Invoice title="Dairy Segar" line="Whipping cream 1L  x 6" />,
  "cream-goods.jpg": () => <Cartons />,
  "cream-label.jpg": () => <Label />,
};

/** A photo by ref: a drawn sample, the person's own photo, or a blank frame. */
export function PhotoView({ photoRef }: { photoRef: string }) {
  const url = useSyncExternalStore(subscribe, () => taken.get(photoRef) ?? null, () => null);
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset
    return <img src={url} alt="Your photo" />;
  }
  const Drawing = DRAWINGS[photoRef] ?? Unknown;
  return <Drawing />;
}
