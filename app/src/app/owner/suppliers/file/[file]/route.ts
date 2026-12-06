import { currentRole } from "../../../../session";
import { appStore } from "../../../../store";

/**
 * A photo or document a Supplier sent on Telegram, kept when it came in (ticket real-shop/05). The
 * Owner's only: everyone else gets 401. Never cached by a shared cache; opened inline, never run as a page.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  if ((await currentRole()) !== "owner") return new Response(null, { status: 401 });
  const id = Number((await params).file);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response(null, { status: 404 });
  const kept = await (await appStore()).owner().suppliers.file(id);
  if (!kept) return new Response(null, { status: 404 });
  // Only types a browser shows safely inline; anything else downloads.
  const inline = /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/.test(kept.mimeType ?? "");
  const name = (kept.fileName ?? `supplier-file-${id}`).replace(/[^\w.\- ]/g, "_");
  return new Response(new Uint8Array(kept.bytes), {
    headers: {
      "content-type": inline ? kept.mimeType! : "application/octet-stream",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
