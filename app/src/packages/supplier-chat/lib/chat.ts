import { createHash, randomBytes } from "node:crypto";
import { agentEventsFor } from "../../agent-events/index.js";
import type { InboundFile, InboundMessage, SendResult, SupplierMessaging, WebhookRequest } from "../../connections/index.js";
import type { Session } from "../../db/index.js";
import { PAUSED_REASON, stopSwitchFor } from "../../stop-switch/index.js";
import type { ChatFile, ChatMessage, ChatSupplier, KeptFile, Received, SentMessage, SupplierChat, WaitsFor } from "./types.js";
import { words } from "./words.js";

/**
 * The largest file kept in the database. A Vercel function answers at most 4.5 MB, so a larger file could
 * not be shown to the Owner from here anyway; it stays in Telegram and the message says so.
 */
export const MAX_KEPT_FILE_BYTES = 4_000_000;
const MAX_TEXT = 4096;

const hash = (code: string) => createHash("sha256").update(code, "utf8").digest("hex");
const iso = (at: string | Date) => new Date(at).toISOString();
const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

interface Options {
  messaging: SupplierMessaging;
  now: () => string;
  shop: string;
}

/** A file as it will be kept: the bytes, or why not. */
type Fetched = InboundFile & { bytes: Uint8Array | null; note: string | null };

/** Thrown inside the receipt's transaction when another request kept the same update first. */
class Repeat extends Error {}

export function chatOn(session: Session, { messaging, now, shop }: Options): SupplierChat {
  const telegram = messaging.startLink("probe") !== null;
  const say = words(shop);
  const log = (s: Session) => agentEventsFor(s);

  async function supplierRow(s: Session, supplierId: number) {
    const [row] = await s.query<{ id: number; name: string; whatsapp: string | null; chat_id: string | null; whatsapp_last_in: string | Date | null }>(
      `select s.id, s.name, s.whatsapp, c.chat_id,
              (select max(m.at) from supplier_messages m where m.supplier_id = s.id and m.direction = 'in' and m.channel = 'whatsapp' and m.update_id is not null) as whatsapp_last_in
       from suppliers s left join supplier_chats c on c.supplier_id = s.id where s.id = $1`,
      [supplierId],
    );
    if (!row) throw new Error("No such Supplier");
    return row;
  }

  /** How the port reaches them: their bound Telegram chat, their WhatsApp number and when they last wrote there. */
  const contactOf = (s: { name: string; whatsapp: string | null; chat_id: string | null; whatsapp_last_in: string | Date | null }) =>
    ({ name: s.name, whatsapp: s.whatsapp, telegramChatId: s.chat_id, whatsappLastIn: s.whatsapp_last_in ? new Date(s.whatsapp_last_in).toISOString() : null });

  /**
   * The Supplier a webhook's chat belongs to: a bound Telegram chat, or (WhatsApp Business, chat "wa:<number>") the
   * Supplier with that WhatsApp number. Null: a stranger.
   */
  async function chatOwner(tx: Session, chatId: string): Promise<{ supplier_id: number } | undefined> {
    if (chatId.startsWith("wa:")) {
      // Saved as typed ("011-1000 003") or as WhatsApp writes it ("60111000003"): compared as WhatsApp writes it (review r1, I-6).
      const [row] = await tx.query<{ supplier_id: number }>(
        `select id as supplier_id from suppliers where regexp_replace(regexp_replace(coalesce(whatsapp, ''), '[^0-9]', '', 'g'), '^0', '60') = $1 order by id limit 1`,
        [chatId.slice(3)],
      );
      return row;
    }
    const [row] = await tx.query<{ supplier_id: number }>(`select supplier_id from supplier_chats where chat_id = $1`, [chatId]);
    return row;
  }

  async function suppliers(onlyId?: number): Promise<ChatSupplier[]> {
    const rows = await session.query<{
      id: number; name: string; whatsapp: string | null; lead_days: number; items: string[] | null;
      chat_id: string | null; tapped_by: string | null; bound_at: string | null; link_made_at: string | null; last_at: string | null; waiting: number;
    }>(
      `select s.id, s.name, s.whatsapp, s.lead_days,
              (select array_agg(distinct i.name order by i.name) from ingredients i
                where i.default_supplier_id = s.id
                   or exists (select 1 from supplier_prices p where p.supplier_id = s.id and p.ingredient_id = i.id)
                   or exists (select 1 from supplier_quotes q where q.supplier_id = s.id and q.ingredient_id = i.id and q.source <> 'sample')) as items,
              c.chat_id, c.tapped_by, c.bound_at,
              (select max(l.created_at) from supplier_link_codes l where l.supplier_id = s.id and l.used_at is null and l.revoked_at is null) as link_made_at,
              (select max(m.at) from supplier_messages m where m.supplier_id = s.id) as last_at,
              (select count(*) from paused_messages p where p.supplier_id = s.id and p.released_at is null and p.waits_for = 'link') as waiting
       from suppliers s left join supplier_chats c on c.supplier_id = s.id
       where $1::bigint is null or s.id = $1
       order by s.name`,
      [onlyId ?? null],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      whatsapp: r.whatsapp,
      items: r.items ?? [],
      leadDays: Number(r.lead_days),
      telegram: !telegram ? "off" : r.chat_id ? "connected" : r.link_made_at ? "link-made" : "not-tapped",
      tappedBy: r.tapped_by,
      boundAt: r.bound_at ? iso(r.bound_at) : null,
      linkMadeAt: r.link_made_at ? iso(r.link_made_at) : null,
      lastMessageAt: r.last_at ? iso(r.last_at) : null,
      waiting: Number(r.waiting),
    }));
  }

  /** Keeps one of our messages with how it went, and logs it. */
  async function keepOutgoing(s: Session, supplierId: number, text: string, result: SendResult, by: "agent" | "person", kind: "sent" | "answered", boundChat: boolean): Promise<SentMessage> {
    const at = now();
    const status = result.kind === "sent" ? "sent" : result.kind === "prepared" ? "prepared" : "failed";
    const channel = result.kind === "sent" ? result.channel : result.kind === "failed" && boundChat ? "telegram" : "whatsapp";
    const link = result.kind === "prepared" ? result.link : null;
    const failure = result.kind === "failed" ? result.reason.slice(0, 500) : null;
    const [row] = await s.query<{ id: number }>(
      `insert into supplier_messages (supplier_id, direction, channel, status, body, at, sent_by, telegram_message_id, link, failure)
       values ($1, 'out', $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      // A WhatsApp message id (wamid) is longer than the column keeps: not kept.
      [supplierId, channel, status, text, at, by === "agent" ? "agent" : "owner", result.kind === "sent" && result.messageId.length <= 32 ? result.messageId : null, link, failure],
    );
    const subject = { supplierId };
    if (status === "failed") await log(s).record({ kind: "held", by, at, reason: failure, subject });
    else await log(s).record({ kind: status === "sent" ? kind : "drafted", by, at, counts: { messages: 1 }, subject });
    return { id: Number(row!.id), status, channel, link, failure };
  }

  /** Downloads what a bound Supplier sent, before the receipt's transaction (no network call inside it). */
  async function fetchFiles(files: InboundFile[]): Promise<Fetched[]> {
    const out: Fetched[] = [];
    for (const f of files) {
      if (f.size !== null && f.size > MAX_KEPT_FILE_BYTES) {
        out.push({ ...f, bytes: null, note: `${say.tooLarge(mb(f.size), mb(MAX_KEPT_FILE_BYTES))} ${say.openInTelegram}` });
      } else if (!messaging.download) {
        out.push({ ...f, bytes: null, note: say.referenceOnly });
      } else {
        const got = await messaging.download(f.fileId, MAX_KEPT_FILE_BYTES);
        out.push(got.kind === "file" ? { ...f, bytes: got.bytes, note: null } : { ...f, bytes: null, note: `${got.reason.replace(/\.?$/, ".")} ${say.openInTelegram}`.slice(0, 300) });
      }
    }
    return out;
  }

  /** What the update does, decided and kept in one transaction; the bot's answer is sent after it commits. */
  async function act(tx: Session, m: InboundMessage, rawBody: string, files: Fetched[]) {
    const at = now();
    // Telegram's own time, unless it is ahead of the shop's clock (the thread is ordered by time).
    const sentAt = m.sentAt && Date.parse(m.sentAt) <= Date.parse(at) ? m.sentAt : at;
    const bound = await chatOwner(tx, m.chatId);
    const viaWhatsapp = m.chatId.startsWith("wa:");
    let outcome: "bound" | "refused" | "message" | "stranger";
    let supplierId: number | null = null;
    let answer: string | null = null;

    if (m.startCode) {
      const [code] = await tx.query<{ id: number; supplier_id: number; used_at: string | null; revoked_at: string | null }>(
        `select id, supplier_id, used_at, revoked_at from supplier_link_codes where code_hash = $1 for update`,
        [hash(m.startCode)],
      );
      if (code && !code.used_at && !code.revoked_at) {
        supplierId = Number(code.supplier_id);
        outcome = "bound";
        answer = say.welcome;
      } else if (code?.used_at && bound && Number(bound.supplier_id) === Number(code.supplier_id)) {
        // Their own link again, from their own chat: already connected, nothing changes.
        supplierId = Number(code.supplier_id);
        outcome = "bound";
        answer = say.already;
      } else {
        outcome = "refused";
        answer = say.refused;
      }
    } else if (bound) {
      outcome = "message";
      supplierId = Number(bound.supplier_id);
    } else {
      outcome = "stranger";
      // A stranger on WhatsApp Business gets no answer: there is no link to tap there.
      answer = viaWhatsapp ? null : /^\/start(?:@\w+)?\s*$/.test(m.text?.trim() ?? "") ? say.startWithoutCode : say.stranger;
    }

    // Kept once: a second request with this update finds the row and changes nothing.
    const kept = await tx.query(
      `insert into telegram_updates (update_id, received_at, body, outcome, supplier_id, answer) values ($1, $2, $3, $4, $5, $6)
       on conflict (update_id) do nothing returning update_id`,
      [m.updateId, at, rawBody, outcome, supplierId, supplierId === null ? answer : null],
    );
    if (!kept.length) throw new Repeat();

    const events = log(tx);
    if (outcome === "bound" && answer === say.welcome) {
      await tx.query(`update supplier_link_codes set used_at = $2 where code_hash = $1`, [hash(m.startCode!), at]);
      // One chat belongs to one Supplier: a tap with another Supplier's link moves it there.
      await tx.query(`delete from supplier_chats where chat_id = $1 and supplier_id <> $2`, [m.chatId, supplierId]);
      await tx.query(
        `insert into supplier_chats (supplier_id, chat_id, tapped_by, bound_at) values ($1, $2, $3, $4)
         on conflict (supplier_id) do update set chat_id = excluded.chat_id, tapped_by = excluded.tapped_by, bound_at = excluded.bound_at`,
        [supplierId, m.chatId, m.from?.slice(0, 200) ?? null, at],
      );
      await events.record({ kind: "linked", by: "agent", at, reason: m.from ? `${m.from} tapped the link` : null, subject: { supplierId: supplierId! } });
    } else if (outcome === "message") {
      const [row] = await tx.query<{ id: number }>(
        `insert into supplier_messages (supplier_id, direction, channel, status, body, at, sent_by, telegram_message_id, update_id)
         values ($1, 'in', $6, 'received', $2, $3, 'supplier', $4, $5) returning id`,
        [supplierId, m.text?.slice(0, MAX_TEXT) ?? null, sentAt, m.messageId.length <= 32 ? m.messageId : null, m.updateId, viaWhatsapp ? "whatsapp" : "telegram"],
      );
      for (const f of files) {
        await tx.query(
          `insert into supplier_message_files (message_id, kind, telegram_file_id, file_name, mime_type, size_bytes, content, note)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [row!.id, f.kind, f.fileId, f.fileName?.slice(0, 255) ?? null, f.mimeType?.slice(0, 120) ?? null, f.bytes?.length ?? f.size, f.bytes ? Buffer.from(f.bytes) : null, f.note],
        );
      }
      await events.record({ kind: "received", by: "agent", at, counts: { messages: 1, files: files.length }, subject: { supplierId: supplierId! } });
    } else if (outcome !== "bound") {
      await events.record({ kind: "received", by: "agent", at, counts: { messages: 1, files: m.files.length }, reason: outcome === "refused" ? say.whyRefused : say.whyStranger });
    }
    return { outcome, supplierId, answer };
  }

  const chat: SupplierChat = {
    telegram,

    suppliers: () => suppliers(),

    async makeLink(supplierId) {
      const code = randomBytes(18).toString("base64url");
      const link = messaging.startLink(code);
      if (!link) throw new Error("Telegram is not connected: set the bot's keys on the server first.");
      const at = now();
      const supplier = await session.transaction(async (tx) => {
        const s = await supplierRow(tx, supplierId);
        await tx.query(`update supplier_link_codes set revoked_at = $2 where supplier_id = $1 and used_at is null and revoked_at is null`, [supplierId, at]);
        await tx.query(`insert into supplier_link_codes (supplier_id, code_hash, created_at) values ($1, $2, $3)`, [supplierId, hash(code), at]);
        await log(tx).record({ kind: "owner_tap", by: "person", at, reason: "Made a Telegram link", subject: { supplierId } });
        return s;
      });
      return { link, invite: say.invite(supplier.name, link, code) };
    },

    async cancelLink(supplierId) {
      await session.query(`update supplier_link_codes set revoked_at = $2 where supplier_id = $1 and used_at is null and revoked_at is null`, [supplierId, now()]);
    },

    async send(supplierId, text, by) {
      const body = text.trim();
      if (!body || body.length > MAX_TEXT) throw new Error(`A message is 1 to ${MAX_TEXT} characters`);
      const s = await supplierRow(session, supplierId);
      // Telegram only: until they tap their link there is no chat to send to, so the message waits for the tap.
      const waitsFor: WaitsFor | null = !s.chat_id ? "link"
        // The stop switch, checked here, right before the port: the agent's message waits while it is off.
        : by === "agent" && !(await stopSwitchFor(session).automatic()) ? "switch" : null;
      if (waitsFor) {
        return session.transaction(async (tx) => {
          const at = now();
          const [row] = await tx.query<{ id: number }>(
            `insert into paused_messages (supplier_id, body, at, waits_for, sent_by) values ($1, $2, $3, $4, $5) returning id`,
            [supplierId, body, at, waitsFor, by === "agent" ? "agent" : "owner"],
          );
          await log(tx).record({ kind: "held", by, at, reason: waitsFor === "link" ? say.waitsForLink(s.name) : PAUSED_REASON, subject: { supplierId } });
          return { id: Number(row!.id), status: "paused" as const, channel: "telegram" as const, link: null, failure: null, waitsFor };
        });
      }
      const result = await messaging.send(contactOf(s), body);
      return session.transaction((tx) => keepOutgoing(tx, supplierId, body, result, by, "sent", s.chat_id !== null));
    },

    async waiting() {
      const rows = await session.query<{ id: number; supplier_id: number; name: string; body: string; at: string }>(
        `select p.id, p.supplier_id, s.name, p.body, p.at from paused_messages p join suppliers s on s.id = p.supplier_id
         where p.released_at is null and p.waits_for = 'switch' order by p.id`,
      );
      return rows.map((r) => ({ id: Number(r.id), supplierId: Number(r.supplier_id), supplier: r.name, text: r.body, at: iso(r.at) }));
    },

    async releasePaused(pausedId) {
      if (!(await stopSwitchFor(session).automatic())) throw new Error("Automatic sending is off: turn it on first, then send");
      // Claimed before it is sent, so two taps at once send it once.
      // Claimed before it is sent, so two taps at once send it once. A message waiting for the Supplier's tap is not the Owner's to send.
      const [claimed] = await session.query<Claimed>(
        `update paused_messages set released_at = $2 where id = $1 and released_at is null and waits_for = 'switch' returning id, supplier_id, body, sent_by`,
        [pausedId, now()],
      );
      if (!claimed) throw new Error("That message is no longer waiting");
      return sendClaimed(claimed);
    },

    async cancelPaused(pausedId) {
      await session.transaction(async (tx) => {
        const at = now();
        const [row] = await tx.query<{ supplier_id: number }>(
          `update paused_messages set released_at = $2, cancelled_at = $2 where id = $1 and released_at is null returning supplier_id`,
          [pausedId, at],
        );
        if (!row) throw new Error("That message is no longer waiting");
        await log(tx).record({ kind: "owner_tap", by: "person", at, reason: "Cancelled a message that waited", subject: { supplierId: Number(row.supplier_id) } });
      });
    },

    async paste(supplierId, text) {
      const body = text.trim();
      if (!body || body.length > MAX_TEXT) throw new Error(`A reply is 1 to ${MAX_TEXT} characters`);
      await supplierRow(session, supplierId);
      return session.transaction(async (tx) => {
        const at = now();
        const [row] = await tx.query<{ id: number }>(
          `insert into supplier_messages (supplier_id, direction, channel, status, body, at, sent_by) values ($1, 'in', 'whatsapp', 'received', $2, $3, 'supplier') returning id`,
          [supplierId, body, at],
        );
        await log(tx).record({ kind: "received", by: "person", at, counts: { messages: 1, files: 0 }, reason: "Pasted from WhatsApp", subject: { supplierId } });
        return Number(row!.id);
      });
    },

    async conversation(supplierId) {
      const [supplier] = await suppliers(supplierId);
      if (!supplier) throw new Error("No such Supplier");
      const rows = await session.query<{
        id: number; direction: ChatMessage["direction"]; channel: ChatMessage["channel"]; status: ChatMessage["status"]; body: string | null;
        at: string; sent_by: ChatMessage["by"]; link: string | null; failure: string | null;
      }>(
        `select id, direction, channel, status, body, at, sent_by, link, failure from supplier_messages where supplier_id = $1 order by at, id`,
        [supplierId],
      );
      const waiting = await session.query<{ id: number; body: string; at: string; waits_for: WaitsFor; sent_by: "agent" | "owner" }>(
        `select id, body, at, waits_for, sent_by from paused_messages where supplier_id = $1 and released_at is null order by id`,
        [supplierId],
      );
      const files = await session.query<{ id: number; message_id: number; kind: ChatFile["kind"]; file_name: string | null; mime_type: string | null; size_bytes: number | null; kept: boolean; note: string | null }>(
        `select f.id, f.message_id, f.kind, f.file_name, f.mime_type, f.size_bytes, f.content is not null as kept, f.note
         from supplier_message_files f join supplier_messages m on m.id = f.message_id where m.supplier_id = $1 order by f.id`,
        [supplierId],
      );
      return {
        supplier,
        messages: rows.map((r) => ({
          id: Number(r.id),
          direction: r.direction,
          channel: r.channel,
          status: r.status,
          text: r.body,
          at: iso(r.at),
          by: r.sent_by,
          link: r.link,
          failure: r.failure,
          files: files.filter((f) => Number(f.message_id) === Number(r.id)).map((f) => ({
            id: Number(f.id), kind: f.kind, fileName: f.file_name, mimeType: f.mime_type, size: f.size_bytes === null ? null : Number(f.size_bytes), kept: f.kept, note: f.note,
          })),
        })).concat(waiting.map((w): ChatMessage => ({
          id: -Number(w.id),
          direction: "out",
          channel: "telegram",
          status: "paused",
          waitsFor: w.waits_for,
          text: w.body,
          at: iso(w.at),
          by: w.sent_by,
          link: null,
          failure: null,
          files: [],
        }))).sort((a, b) => a.at.localeCompare(b.at) || Math.abs(a.id) - Math.abs(b.id)),
      };
    },

    async file(fileId): Promise<KeptFile | null> {
      const [row] = await session.query<{ file_name: string | null; mime_type: string | null; content: Uint8Array | null }>(
        `select file_name, mime_type, content from supplier_message_files where id = $1`,
        [fileId],
      );
      return row?.content ? { fileName: row.file_name, mimeType: row.mime_type, bytes: new Uint8Array(row.content) } : null;
    },

    async receive(request: WebhookRequest): Promise<Received> {
      const verified = messaging.verifyWebhook(request);
      if (!verified.ok) return verified;
      if (!verified.event) return { ok: true, outcome: "ignored", supplierId: null };
      // WhatsApp may batch several messages in one signed request: each is kept once by its own id (review r1, I-5).
      const all = [verified.event, ...(verified.more ?? [])];
      const results: Received[] = [];
      for (const m of all) results.push(await receiveOne(m, request.rawBody));
      if (all.length === 1) return results[0]!;
      const kept = results.filter((r): r is Extract<Received, { ok: true }> => r.ok && r.outcome !== "repeat");
      const ids = [...new Set(kept.filter((r) => r.outcome === "message" && r.supplierId !== null).map((r) => r.supplierId!))];
      const first = kept[0] ?? results[0]!;
      return first.ok ? { ...first, supplierIds: ids } : first;
    },
  };

  async function receiveOne(m: InboundMessage, rawBody: string): Promise<Received> {
    {
      const repeat = { ok: true as const, outcome: "repeat" as const, supplierId: null };
      if ((await session.query(`select 1 from telegram_updates where update_id = $1`, [m.updateId])).length) return repeat;

      // Files only from a bound Supplier's chat, fetched before the transaction.
      const bound = m.files.length && !m.startCode ? await chatOwner(session, m.chatId) : undefined;
      const files = bound ? await fetchFiles(m.files) : [];

      let done: Awaited<ReturnType<typeof act>>;
      try {
        done = await session.transaction((tx) => act(tx, m, rawBody, files));
      } catch (error) {
        if (error instanceof Repeat) return repeat;
        throw error;
      }

      if (done.answer && !(await stopSwitchFor(session).automatic())) {
        // The bot's own answer is an automatic send too: while the switch is off it is not sent.
        await log(session).record({ kind: "held", by: "agent", at: now(), reason: "Automatic sending is off: the bot did not answer", subject: done.supplierId === null ? undefined : { supplierId: done.supplierId } });
      } else if (done.answer) {
        const to = { name: m.from ?? "Supplier", telegramChatId: m.chatId };
        const result = await messaging.send(to, done.answer);
        if (done.supplierId !== null) {
          await session.transaction((tx) => keepOutgoing(tx, done.supplierId!, done.answer!, result, "agent", "answered", true));
        } else {
          await log(session).record(result.kind === "failed"
            ? { kind: "held", by: "agent", at: now(), reason: result.reason }
            : { kind: "answered", by: "agent", at: now(), counts: { messages: 1 } });
        }
      }
      if (done.outcome === "bound" && done.answer === say.welcome) await afterTap(done.supplierId!);
      return { ok: true, outcome: done.outcome, supplierId: done.supplierId };
    }
  }

  type Claimed = { id: number; supplier_id: number; body: string; sent_by: "agent" | "owner" };

  /** Sends a waiting message already claimed (released_at set), keeps it and links the two. */
  async function sendClaimed(claimed: Claimed): Promise<SentMessage> {
    const s = await supplierRow(session, Number(claimed.supplier_id));
    const result = await messaging.send(contactOf(s), claimed.body);
    return session.transaction(async (tx) => {
      const kept = await keepOutgoing(tx, s.id, claimed.body, result, claimed.sent_by === "agent" ? "agent" : "person", "sent", s.chat_id !== null);
      await tx.query(`update paused_messages set message_id = $2 where id = $1`, [claimed.id, kept.id]);
      return kept;
    });
  }

  /**
   * A Supplier just tapped their link: what waited for the tap goes out on Telegram, oldest first. Sending it is
   * automatic, so while automatic sending is off it joins the Owner's Send-or-Cancel list instead (ADR-0014).
   */
  async function afterTap(supplierId: number) {
    if (!(await stopSwitchFor(session).automatic())) {
      await session.query(`update paused_messages set waits_for = 'switch' where supplier_id = $1 and released_at is null and waits_for = 'link'`, [supplierId]);
      return;
    }
    // Claimed one at a time, so a second webhook for the same tap cannot send one twice.
    for (;;) {
      const [claimed] = await session.query<Claimed>(
        `update paused_messages set released_at = $2
         where id = (select id from paused_messages where supplier_id = $1 and released_at is null and waits_for = 'link' order by id limit 1)
           and released_at is null
         returning id, supplier_id, body, sent_by`,
        [supplierId, now()],
      );
      if (!claimed) return;
      await sendClaimed(claimed);
    }
  }
  return chat;
}
