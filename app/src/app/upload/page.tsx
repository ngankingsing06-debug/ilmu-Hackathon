import { notFound } from "next/navigation";
import { UploadSales } from "../../ui/upload-sales";
import { currentLanguage } from "../language";
import { appMode } from "../mode";
import "../owner/setup/setup.css";

export const dynamic = "force-dynamic";

export const metadata = { referrer: "no-referrer" as const, robots: { index: false, follow: false } };

/**
 * The POS computer's upload-only page (pic/stockvia-shop-4-purchasing.png, 16; ticket real-shop/09). No
 * sign-in: the link's token after `#` is the key, and it opens nothing but this page's one upload.
 */
export default async function UploadPage() {
  if (appMode(process.env) !== "shop") notFound();
  const locale = await currentLanguage();
  return (
    <main>
      <UploadSales locale={locale} />
    </main>
  );
}
