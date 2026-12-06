// Suppliers send photos (a delivery note, a damaged box) and documents (a price list PDF) on Telegram
// (ticket real-shop/05). The adapter reads them from recorded updates and downloads them through the Bot
// API's getFile, checked against a recording HTTP stub (never the real Telegram).
import { describe, expect, test } from "vitest";
import { connectionsFromEnv } from "../index.js";
import { memoryConnections } from "../memory.js";
import { recordingFetch } from "../recording-fetch.js";

const TELEGRAM = { TELEGRAM_BOT_TOKEN: "123:ABC", TELEGRAM_BOT_USERNAME: "kedai_bot", TELEGRAM_WEBHOOK_SECRET: "s3cret_token-1" };
const hook = (body: unknown) => ({ headers: new Headers({ "X-Telegram-Bot-Api-Secret-Token": "s3cret_token-1" }), rawBody: JSON.stringify(body) });

// Recorded from the Bot API's documented Update / Message / PhotoSize / Document shapes.
const PHOTO_UPDATE = {
  update_id: 9002,
  message: {
    message_id: 6,
    from: { id: 555, is_bot: false, first_name: "Ah Seng", username: "ahseng_bm" },
    chat: { id: 555, first_name: "Ah Seng", type: "private" },
    date: 1796436000,
    photo: [
      { file_id: "AgAD-small", file_unique_id: "s1", file_size: 1200, width: 90, height: 67 },
      { file_id: "AgAD-big", file_unique_id: "b1", file_size: 84211, width: 1280, height: 960 },
    ],
    caption: "Delivery note for Thu",
  },
};
const DOCUMENT_UPDATE = {
  update_id: 9003,
  message: {
    message_id: 7,
    from: { id: 555, is_bot: false, first_name: "Ah Seng" },
    chat: { id: 555, type: "private" },
    date: 1796436060,
    document: { file_name: "pricelist-dec.pdf", mime_type: "application/pdf", file_id: "BQAD-doc", file_unique_id: "d1", file_size: 231000 },
  },
};

describe("Telegram: photos and documents from a Supplier", () => {
  test("a photo is read as its largest size, with the caption as text and Telegram's time", () => {
    const c = connectionsFromEnv(TELEGRAM);
    expect(c.messaging.verifyWebhook(hook(PHOTO_UPDATE))).toEqual({
      ok: true,
      event: {
        updateId: 9002, chatId: "555", messageId: "6", text: "Delivery note for Thu", startCode: null, from: "ahseng_bm",
        sentAt: "2026-12-05T02:00:00.000Z",
        files: [{ kind: "photo", fileId: "AgAD-big", fileName: null, mimeType: "image/jpeg", size: 84211 }],
      },
    });
  });

  test("a document keeps its name and type", () => {
    const c = connectionsFromEnv(TELEGRAM);
    const read = c.messaging.verifyWebhook(hook(DOCUMENT_UPDATE));
    expect(read).toMatchObject({ ok: true, event: { text: null, files: [{ kind: "document", fileId: "BQAD-doc", fileName: "pricelist-dec.pdf", mimeType: "application/pdf", size: 231000 }] } });
  });

  test("download: getFile, then the file from Telegram's file host", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const http = recordingFetch({ json: { ok: true, result: { file_id: "AgAD-big", file_size: 7, file_path: "photos/file_12.jpg" } } }, { bytes });
    const c = connectionsFromEnv(TELEGRAM, { fetch: http.fetch });
    const got = await c.messaging.download!("AgAD-big", 1000);
    expect(got).toEqual({ kind: "file", bytes });
    expect(http.calls.map((x) => [x.method, x.url])).toEqual([
      ["POST", "https://api.telegram.org/bot123:ABC/getFile"],
      ["GET", "https://api.telegram.org/file/bot123:ABC/photos/file_12.jpg"],
    ]);
    expect(JSON.parse(http.calls[0]!.body)).toEqual({ file_id: "AgAD-big" });
  });

  test("a file over the limit is not fetched, and no failure shows the token", async () => {
    const http = recordingFetch({ json: { ok: true, result: { file_id: "BQAD-doc", file_size: 9_000_000, file_path: "documents/file_3.pdf" } } });
    const c = connectionsFromEnv(TELEGRAM, { fetch: http.fetch });
    expect(await c.messaging.download!("BQAD-doc", 4_000_000)).toEqual({ kind: "failed", reason: "The file is 8.6 MB, more than the 3.8 MB Stockvia keeps" });
    expect(http.calls).toHaveLength(1);

    const broken = recordingFetch({ json: { ok: true, result: { file_path: "documents/file_3.pdf" } } }, { status: 404, text: "Not Found" });
    const failed = await connectionsFromEnv(TELEGRAM, { fetch: broken.fetch }).messaging.download!("BQAD-doc", 4_000_000);
    expect(failed).toEqual({ kind: "failed", reason: "Telegram answered 404 for the file" });
    expect(JSON.stringify(failed)).not.toContain("123:ABC");
  });

  test("the memory adapter downloads what the test scripts", async () => {
    const c = memoryConnections({ files: { "F1": new Uint8Array([1, 2]) } });
    expect(await c.messaging.download!("F1", 10)).toEqual({ kind: "file", bytes: new Uint8Array([1, 2]) });
    expect(await c.messaging.download!("F2", 10)).toEqual({ kind: "failed", reason: "memory has no file F2" });
  });
});
