import { shopManifest } from "../../../ui/shop/manifest";
import { shopName } from "../../../ui/shop/chrome";
import { shopOnline } from "../../store";

export const dynamic = "force-dynamic";

/** The customer app's install manifest (ui/shop/manifest.ts): opens /shop under the shop's own name. */
export async function GET(): Promise<Response> {
  const info = await (await shopOnline()).front.info();
  return new Response(JSON.stringify(shopManifest(shopName(info))), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
