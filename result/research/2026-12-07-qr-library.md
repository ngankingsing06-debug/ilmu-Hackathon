# QR code library for the counter poster (2026-12-07)

Assessment before install, as CLAUDE.md "Third-party tools and models" asks. Decision: user chose a small vetted library over a hand-written encoder or no QR (grilling-log Q55 "linked from WhatsApp and a counter QR"; customer app v3 review round 2, item 7).

## Candidates

| | `uqr` 0.1.3 | `qrcode-generator` 2.0.4 |
|---|---|---|
| Repository | github.com/unjs/uqr (maintainers pi0, antfu) | github.com/kazuhikoarase/qrcode-generator |
| License | MIT | MIT |
| Last publish | 2026-04-03 | 2025-08-07 |
| Unpacked size | 79 KB (one 27 KB module, ESM + CJS, typings) | 556 KB |
| Dependencies | none | none |
| Install scripts | none (`scripts` are only build, lint, test, release) | not checked |

Chosen: **`uqr`**: smaller, typed, ESM, maintained, and its encoder is Project Nayuki's QR-Code-generator (a widely used reference implementation), as its README credits.

## What was read

Tarball `uqr-0.1.3.tgz` (integrity `sha512-0rjE8iEJe4YmT9TOhwsZtqCMRLc5DXZUI2UEYUUg63ikBkqqE5EYWaI0etFe/5KUcmcYwLih2RND1kq+hrUJXA==`), unpacked in the scratchpad, never installed into `app/` before this note:

- `package.json`: no dependencies, no `preinstall`/`postinstall`.
- `README.md`: API `encode`, `renderSVG`, `renderUnicode`, `renderANSI`.
- `dist/index.mjs` read in full (740 lines): pure computation: segment encoding (numeric, alphanumeric, UTF-8 bytes), Reed–Solomon error correction, masking with penalty scoring, a border; `renderSVG` escapes its colour attributes. No `import`, `require`, network, file system, `process`, `eval` or `Function`.
- Quirk: `encode` defaults to `ecc: "L"`, `border: 1` and does not boost the error-correction level (Nayuki boosts by default). We pass `ecc: "M"` and `border: 4` (the 4-module quiet zone the QR standard asks for).

## Checked by hand

Generated 20 codes (5 texts: localhost and https shop URLs, a URL with a query, `HELLO 123`, Chinese and Malay text; each at L, M, Q, H) and decoded them with OpenCV 4.13 `QRCodeDetector`: **20 of 20 decoded to the exact input** (versions 1–6). Script in the session scratchpad, not kept.

Not verified: scanning a printed poster with real phone cameras (iPhone and Android) at counter distance; do that once the poster is printed.

## How it is used

Only server-side: `encode(url, { ecc: "M", border: 4 }).data` → our own SVG `<path>` in the poster component (no `dangerouslySetInnerHTML`). The URL comes from `STOCKVIA_SHOP_URL` (`/shop`), never from the request.
