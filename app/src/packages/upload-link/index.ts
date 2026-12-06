/**
 * The POS computer's upload-only link (spec "Upload-only device link", GLOSSARY "Upload-only Link"): a long
 * random token that can post a POS export and answer how many lines arrived, nothing else. Only the token's
 * sha256 is kept; the Owner makes, lists and revokes links. Each upload is a normal POS import (source
 * `upload_link`), so it is listed on the Owner home page with Undo for 24 hours.
 *
 * Limits: one file at most 4 MB (Vercel's body limit is 4.5 MB), 10 uploads an hour per link (refused tries
 * count too).
 */
import { createHash, randomBytes } from "node:crypto";
import type { Session } from "../db/index.js";
import { salesFor, type PosFormat } from "../sales/index.js";

export const MAX_UPLOAD_BYTES = 4_000_000;
export const UPLOADS_PER_HOUR = 10;

export interface UploadLink {
  id: number;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  lastUpload: string | null;
  /** Uploads in the last hour (refused ones too). */
  lastHour: number;
}

/** All the link's page is ever told. */
export type UploadAnswer =
  | { ok: true; lines: number; newReceipts: number; salesTo: string | null; refunds: number; newProducts: number; skipped: number }
  | { ok: false; reason: string };

export interface UploadLinks {
  /** Owner only. The token is returned once (it goes after `#` in the link) and never stored. */
  make(label: string): Promise<{ id: number; token: string }>;
  list(): Promise<UploadLink[]>;
  revoke(id: number): Promise<void>;
  /** Whether a token belongs to a live link (the page's first look); says nothing else. */
  check(token: string): Promise<boolean>;
  /** One upload through a link. Refused: unknown or revoked link, too big, empty, too many this hour. */
  upload(token: string, csv: string, format?: PosFormat): Promise<UploadAnswer>;
}

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const TOKEN = /^[A-Za-z0-9_-]{40,100}$/;
const SWITCHED_OFF = "This link does not work any more. Ask the Owner for the new one.";

/** `now`: the shop's clock (ISO with offset). The session acts as the Owner's database role. */
export function uploadLinksFor(session: Session, options: { now: () => string }): UploadLinks {
  const owner = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner manages upload links");
  };
  async function live(token: string): Promise<number | null> {
    if (typeof token !== "string" || !TOKEN.test(token)) return null;
    const [row] = await session.query<{ id: number }>(`select id from upload_links where token_hash = $1 and revoked_at is null`, [sha256(token)]);
    return row ? Number(row.id) : null;
  }

  return {
    async make(label) {
      owner();
      const name = typeof label === "string" ? label.trim().replace(/\s+/g, " ").slice(0, 60) : "";
      const token = randomBytes(32).toString("base64url");
      const [row] = await session.query<{ id: number }>(
        `insert into upload_links (token_hash, label, created_at) values ($1, $2, $3) returning id`,
        [sha256(token), name || "POS computer", options.now()],
      );
      return { id: Number(row!.id), token };
    },

    async list() {
      owner();
      const rows = await session.query<{ id: number; label: string; createdAt: Date; revokedAt: Date | null; lastUpload: Date | null; lastHour: number }>(
        `select l.id, l.label, l.created_at as "createdAt", l.revoked_at as "revokedAt",
                (select max(u.at) from link_uploads u where u.link_id = l.id) as "lastUpload",
                (select count(*)::int from link_uploads u where u.link_id = l.id and u.at > $1::timestamptz - interval '1 hour') as "lastHour"
         from upload_links l order by l.revoked_at is not null, l.created_at desc`, [options.now()],
      );
      const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
      return rows.map((r) => ({ id: Number(r.id), label: r.label, createdAt: iso(r.createdAt)!, revokedAt: iso(r.revokedAt), lastUpload: iso(r.lastUpload), lastHour: r.lastHour }));
    },

    async revoke(id) {
      owner();
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Unknown link");
      const done = await session.query(`update upload_links set revoked_at = $2 where id = $1 and revoked_at is null returning id`, [id, options.now()]);
      if (!done.length) throw new Error("That link is already switched off");
    },

    check: async (token) => (await live(token)) !== null,

    async upload(token, csv, format) {
      const linkId = await live(token);
      if (linkId === null) return { ok: false, reason: SWITCHED_OFF };
      const at = options.now();
      const refuse = async (reason: string): Promise<UploadAnswer> => {
        await session.query(`insert into link_uploads (link_id, at, outcome, reason) values ($1, $2, 'refused', $3)`, [linkId, at, reason]);
        return { ok: false, reason };
      };
      const [{ n }] = (await session.query<{ n: number }>(
        `select count(*)::int as n from link_uploads where link_id = $1 and at > $2::timestamptz - interval '1 hour'`, [linkId, at],
      )) as [{ n: number }];
      // Over the limit nothing more is written, so a flood cannot fill the table either.
      if (n >= UPLOADS_PER_HOUR) return { ok: false, reason: `At most ${UPLOADS_PER_HOUR} uploads an hour. Try again later.` };
      if (typeof csv !== "string" || !csv.trim()) return refuse("That file is empty. Export the sales from the POS as CSV.");
      if (Buffer.byteLength(csv, "utf8") > MAX_UPLOAD_BYTES) return refuse("That file is over 4 MB. Export fewer days at a time.");
      let result;
      try {
        result = await salesFor(session, { retail: true }).importPosCsv(csv, format, { at, source: "upload_link", linkId });
      } catch (error) {
        return refuse(error instanceof Error && /missing the columns/.test(error.message) ? error.message : "That file is not a POS sales export (CSV).");
      }
      await session.query(`insert into link_uploads (link_id, at, outcome, import_id) values ($1, $2, 'imported', $3)`, [linkId, at, result.importId]);
      return {
        ok: true,
        lines: result.lines,
        newReceipts: result.receipts,
        salesTo: result.covers?.to ?? null,
        refunds: result.refunds,
        newProducts: result.newProducts.length,
        skipped: result.skipped.length,
      };
    },
  };
}
