/**
 * Setup and imports in the real shop (ticket real-shop/09; board 4 screens 16, 20, 21): the POS computer's
 * upload-only link, the imports listed on the Owner home page with Undo for 24 hours, the setup check, the
 * setup sheets and the Supplier chat backfill. A clean API for the Owner's own import wizard (ticket 18):
 * read a file, see what it would do, do it, undo it.
 */
import type { Bakery } from "../../day/index.js";
import { OWNER, type Db } from "../../db/index.js";
import { salesFor, skipKind, UNDO_HOURS, type ImportResult, type PosFormat, type PosImportRecord, type SkipKind } from "../../sales/index.js";
import { sampleDataFor, type SampleCounts } from "../../sample-data/index.js";
import { chatImportsFor, type ChatImportInput, type ChatReading } from "../../setup/chat.js";
import { answerColumns, recognisePosColumns, type ColumnField, type ColumnGuess } from "../../setup/columns.js";
import { parseItemsSheet, parseStockSheet, parseSuppliersSheet, setupFor, type SetupCheck } from "../../setup/index.js";
import { uploadLinksFor, type UploadAnswer, type UploadLink } from "../../upload-link/index.js";

export type OwnerImport = PosImportRecord & { canUndo: boolean };
export type OwnerSetupCheck = SetupCheck;
export type OwnerChatReading = ChatReading;
export type OwnerUploadLink = UploadLink;
export type UploadPageAnswer = UploadAnswer;

export interface OwnerSetup {
  /** POS imports of the last 7 days, newest first; `canUndo` for 24 hours after each. */
  imports(): Promise<OwnerImport[]>;
  undoImport(id: number): Promise<{ receipts: number; lines: number; products: number }>;
  links(): Promise<OwnerUploadLink[]>;
  /** A new upload-only link; the token is shown once (it goes after `#`). */
  makeLink(label: string): Promise<{ id: number; token: string }>;
  revokeLink(id: number): Promise<void>;
  /** Screen 20: what a POS export allows. Writes nothing. */
  check(csv: string, format?: PosFormat | null): Promise<OwnerSetupCheck>;
  suppliersSheet(csv: string): Promise<{ added: number; updated: number }>;
  itemsSheet(csv: string, stockStartedOn: string): Promise<{ linked: number; supplierItems: number }>;
  openingStock(csv: string, day: string): Promise<{ items: number }>;
  /** Suppliers with how many of the shop's items they have names for (the chat reader needs them). */
  chatSuppliers(): Promise<{ id: number; name: string; items: number; lastImport: string | null }[]>;
  /** Screen 21. `preview` writes nothing; `importChat` keeps the prices and drops the file. */
  previewChat(input: ChatImportInput): Promise<OwnerChatReading>;
  importChat(input: ChatImportInput): Promise<OwnerChatReading & { baselines: number; fileDeletedAt: string }>;
  /** The wizard's hub: what is connected so far, and whether sample data is still shown. */
  connectStatus(): Promise<ConnectStatus>;
  /**
   * The Owner's own POS export (board 6, 30–31): its columns recognised (a remembered mapping asks nothing),
   * the questions only where Stockvia is unsure, and once answered the import's dry run. Writes nothing.
   */
  readPosFile(csv: string, answers?: ColumnAnswers): Promise<OwnerPosFile>;
  /**
   * Imports it (board 6, 32) and remembers the mapping for the next file and the upload link. While sample
   * data is there it is refused unless `switchFromSample` (the Owner's confirmation): then the sample data is
   * removed first, in its own step, and the import follows.
   */
  importPosFile(csv: string, answers: ColumnAnswers, options: { switchFromSample: boolean }): Promise<OwnerImported>;
  /** What switching from the sample data removes; null when there is none (board 6, 34). */
  sampleData(): Promise<SampleCounts | null>;
  switchToOwnData(): Promise<SampleCounts>;
  /** A sheet to fill in (board 6, 33): the Suppliers and items templates, or the shop's managed items to count. */
  sheetTemplate(kind: "suppliers" | "items" | "stock"): Promise<string>;
}

export type { ColumnField, ColumnGuess, SampleCounts };
export type ColumnAnswers = Partial<Record<ColumnField, string>>;

/** What an import of the Owner's file does (ticket real-shop/18, board 6 screen 31), before or after it is saved. */
export interface OwnerImportPreview {
  receipts: number;
  lines: number;
  /** Receipts already imported before: not counted twice. */
  duplicates: number;
  refunds: number;
  voids: number;
  decimalLines: number;
  tradeReceipts: number;
  /** Products the shop's list gets from this file. */
  newProducts: number;
  /** Receipts in the file whose quantities differ from the ones imported before (kept as they were). */
  changedReceipts: number;
  covers: { from: string; to: string } | null;
  /** Rows not imported, grouped by why, with the first example of each. */
  skipped: { rows: number; kinds: { kind: SkipKind; rows: number; first: { line: number; reason: string } }[] };
  /** The sample data the import removes first (screen 31's amber card); null when there is none. */
  sample: SampleCounts | null;
}

export interface OwnerPosFile {
  guess: ColumnGuess;
  /** Complete once every question is answered (or there was none). */
  format: PosFormat | null;
  /** The import's own dry run with that format; null until the format is complete. */
  preview: OwnerImportPreview | null;
}

export type OwnerImported = OwnerImportPreview & { importId: number | null; undoUntil: string | null; switched: SampleCounts | null };

/** Where the Owner is in connecting the shop's data (board 6 screen 29). */
export interface ConnectStatus {
  sample: boolean;
  sales: { imports: number; lines: number; to: string | null };
  suppliers: number;
  managed: number;
  counted: number;
  chats: number;
}

export interface UploadPage {
  /** Whether the link works (the page's first look); nothing else. */
  check(token: string): Promise<boolean>;
  send(token: string, csv: string): Promise<UploadPageAnswer>;
}

/** The import's result as the Owner's preview shows it. */
function previewOf(r: ImportResult, sample: SampleCounts | null): OwnerImportPreview {
  const kinds = new Map<SkipKind, OwnerImportPreview["skipped"]["kinds"][number]>();
  for (const s of r.skipped) {
    const kind = skipKind(s.reason);
    const k = kinds.get(kind);
    if (k) k.rows++;
    else kinds.set(kind, { kind, rows: 1, first: { line: s.line, reason: s.reason } });
  }
  return {
    receipts: r.receipts, lines: r.lines, duplicates: r.duplicates, refunds: r.refunds, voids: r.voids,
    decimalLines: r.decimalLines, tradeReceipts: r.tradeReceipts, newProducts: r.newProducts.length,
    changedReceipts: r.changedReceipts.length, covers: r.covers,
    skipped: { rows: r.skipped.length, kinds: [...kinds.values()].sort((a, b) => b.rows - a.rows) },
    sample,
  };
}

export function setupScreens(bakery: Bakery, db: Db, options: {
  now: () => string; today: () => string; posFormat: () => Promise<PosFormat | null>;
  /** Keeps the Owner's confirmed mapping (Owner memory): the next file and the upload link read it. */
  rememberPosFormat?: (format: PosFormat) => Promise<void>;
  /** After the switch: forget what the Owner's screens remembered about sample rows (Owner memory). */
  forgetSampleMemory?: () => Promise<void>;
  /** After every committed import (not a preview, not an Undo): the run after a sales upload (ticket 13). */
  afterImport?: () => Promise<void>;
}): OwnerSetup {
  const owner = db.as(OWNER);
  const sample = () => sampleDataFor(owner);
  const sampleCounts = async () => ((await sample().present()) ? sample().preview() : null);
  async function readFile(csv: string, answers?: ColumnAnswers): Promise<OwnerPosFile & { format: PosFormat | null }> {
    if (typeof csv !== "string" || !csv.trim()) throw new Error("That file is empty. Export the sales from the POS as CSV.");
    const guess = recognisePosColumns(csv, await options.posFormat());
    if (!guess.header.length) throw new Error("That file is empty. Export the sales from the POS as CSV.");
    const format = guess.questions.length === 0 ? guess.format : answers && Object.keys(answers).length ? answerColumns(guess, answers) : null;
    return { guess, format, preview: null };
  }
  const switchNow = async () => {
    const removed = await sample().remove();
    await options.forgetSampleMemory?.();
    await log.record({
      kind: "owner_tap", by: "person", at: options.now(),
      reason: `Switched from the sample data to the shop's own (${removed.rows} sample rows removed)`,
      counts: { products: removed.products, receipts: removed.receipts, suppliers: removed.suppliers },
    });
    return removed;
  };
  const sales = () => salesFor(owner, { retail: true });
  const setup = () => setupFor(owner);
  const log = bakery.events(OWNER);
  const days = (n: number) => new Date(Date.parse(options.now()) - n * 86_400_000).toISOString();
  return {
    async imports() {
      const now = Date.parse(options.now());
      // A connected POS brings sales in all day: its checks are on Connections (design 40), not one line each here.
      return (await sales().imports(days(7))).filter((i) => i.source !== "pos").map((i) => ({ ...i, canUndo: i.undoUntil !== null && Date.parse(i.undoUntil) > now }));
    },
    async undoImport(id) {
      const done = await sales().undoImport(id, options.now());
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Undid a POS import (${done.lines} lines)`, counts: done, subject: { importId: id } });
      return done;
    },
    links: () => uploadLinksFor(owner, options).list(),
    async makeLink(label) {
      const made = await uploadLinksFor(owner, options).make(label);
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: "Made an upload-only link", subject: { linkId: made.id } });
      return made;
    },
    async revokeLink(id) {
      await uploadLinksFor(owner, options).revoke(id);
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: "Switched an upload-only link off", subject: { linkId: id } });
    },
    async check(csv, format) {
      return setup().check(csv, { format: format ?? (await options.posFormat()) ?? undefined });
    },
    suppliersSheet: async (csv) => setup().suppliers(parseSuppliersSheet(csv)),
    itemsSheet: async (csv, startedOn) => setup().items(parseItemsSheet(csv), { stockStartedOn: startedOn }),
    openingStock: async (csv, day) => setup().openingStock(parseStockSheet(csv), { day }),
    async chatSuppliers() {
      const rows = await owner.query<{ id: number; name: string; items: number; lastImport: Date | null }>(
        `select s.id, s.name, (select count(*)::int from supplier_items si where si.supplier_id = s.id) as items,
                (select max(c.imported_at) from chat_imports c where c.supplier_id = s.id) as "lastImport"
         from suppliers s order by s.name`,
      );
      return rows.map((r) => ({ id: Number(r.id), name: r.name, items: r.items, lastImport: r.lastImport ? new Date(r.lastImport).toISOString() : null }));
    },
    async connectStatus() {
      const [row] = await owner.query<{ imports: number; lines: number; to: string | null; suppliers: number; managed: number; counted: number; chats: number }>(
        `select (select count(*)::int from pos_imports where undone_at is null and lines > 0) as imports,
                (select coalesce(sum(lines), 0)::int from pos_imports where undone_at is null) as lines,
                (select max(covers_to)::text from pos_imports where undone_at is null and lines > 0) as "to",
                (select count(*)::int from suppliers) as suppliers,
                (select count(*)::int from products where stock_item_id is not null) as managed,
                (select count(distinct ingredient_id)::int from stock_movements where note = 'opening count') as counted,
                (select count(*)::int from chat_imports) as chats`,
      );
      return { sample: await sample().present(), sales: { imports: row!.imports, lines: row!.lines, to: row!.to }, suppliers: row!.suppliers, managed: row!.managed, counted: row!.counted, chats: row!.chats };
    },
    async readPosFile(csv, answers) {
      const read = await readFile(csv, answers);
      if (!read.format) return read;
      const result = await sales().importPosCsv(csv, read.format, { dryRun: true, at: options.now() });
      return { ...read, preview: previewOf(result, await sampleCounts()) };
    },
    async importPosFile(csv, answers, { switchFromSample }) {
      const read = await readFile(csv, answers);
      if (!read.format) throw new Error("Answer the questions about the columns first");
      // The sample data goes first, in its own confirmed step: the import itself refuses to mix them.
      const switched = switchFromSample && (await sample().present()) ? await switchNow() : null;
      const result = await sales().importPosCsv(csv, read.format, { at: options.now(), source: "owner" });
      await options.rememberPosFormat?.(read.format);
      if (result.importId !== null) await options.afterImport?.();
      await log.record({
        kind: "imported", by: "person", at: options.now(),
        reason: `Imported the shop's own sales (${result.lines} lines${result.covers ? `, ${result.covers.from} to ${result.covers.to}` : ""})`,
        counts: { lines: result.lines, receipts: result.receipts },
        ...(result.importId !== null ? { subject: { importId: result.importId } } : {}),
      });
      const undoUntil = result.importId === null ? null : new Date(Date.parse(options.now()) + UNDO_HOURS * 3_600_000).toISOString();
      return { ...previewOf(result, null), importId: result.importId, undoUntil, switched };
    },
    sampleData: sampleCounts,
    async sheetTemplate(kind) {
      const csv = (rows: string[][]) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
      if (kind === "suppliers") return csv([["supplier", "whatsapp", "telegram", "lead_days", "order_cycle_days", "delivers"], ["Kedai Borong Contoh", "60123456789", "@kedaiborong", "2", "7", "yes"]]);
      if (kind === "items") {
        return csv([
          ["product", "unit", "pack_size", "supplier", "supplier_names", "supplier_code", "units_per_pack", "pack_label", "contract", "needs_expiry", "shelf_days", "safety_stock"],
          ["Tepung Gandum 1kg", "pcs", "1", "Kedai Borong Contoh", "tepung gandum|flour 1kg", "", "10", "bag of 10", "no", "yes", "180", "5"],
        ]);
      }
      const items = await owner.query<{ name: string }>(`select name from products where stock_item_id is not null order by name`);
      return csv([["product", "quantity", "expiry"], ...items.map((i) => [i.name, "", ""])]);
    },
    async switchToOwnData() {
      if (!(await sample().present())) throw new Error("There is no starter data to remove: the shop already shows its own data");
      return switchNow();
    },
    previewChat: (input) => chatImportsFor(owner, options).preview(input),
    async importChat(input) {
      const done = await chatImportsFor(owner, options).commit(input);
      await log.record({
        kind: "imported", by: "person", at: options.now(),
        counts: { messages: done.messages, prices: done.prices, held: done.held },
        reason: `Chat export from ${done.supplier} read; the file was deleted`,
        subject: { supplierId: input.supplierId, chatImportId: done.importId },
      });
      return done;
    },
  };
}

/** The upload-only page's two calls. Each upload is logged as the agent's import (no person is signed in). */
export function uploadPage(bakery: Bakery, db: Db, options: { now: () => string; posFormat: () => Promise<PosFormat | null>; afterImport?: () => Promise<void> }): UploadPage {
  const links = () => uploadLinksFor(db.as(OWNER), options);
  return {
    check: (token) => links().check(token),
    async send(token, csv) {
      const answer = await links().upload(token, csv, (await options.posFormat()) ?? undefined);
      if (answer.ok) {
        await bakery.events(OWNER).record({ kind: "imported", by: "agent", at: options.now(), counts: { lines: answer.lines, receipts: answer.newReceipts }, reason: "Sales file from the upload-only link" });
        await options.afterImport?.();
      }
      return answer;
    },
  };
}

export { UNDO_HOURS };
