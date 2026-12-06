import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../ui/locale";
import { currentLanguage } from "../../language";
import { appMode } from "../../mode";
import { enrolmentLabel } from "../../session";
import { enrolByLink } from "../../sign-in/actions";
import "../../sign-in/sign-in.css";

export const dynamic = "force-dynamic";

/**
 * The Owner's one-time link (pic/stockvia-shop-4-purchasing.png, 15). Opening it, as a WhatsApp link
 * preview does, uses nothing; only the "Enrol this phone" button does (a POST).
 */
export default async function EnrolPage({ params }: { params: Promise<{ token: string }> }) {
  if (appMode(process.env) !== "shop") notFound();
  const [{ token }, locale] = await Promise.all([params, currentLanguage()]);
  const t = (key: string, values?: Record<string, string>) => translate(locale, key, values);
  const label = token.length <= 100 ? await enrolmentLabel(token) : null;
  return (
    <main className="merchant-sign-in">
      <div className="merchant-sign-in-art" aria-hidden="true"><span className="brand-mark" /></div>
      <section className="merchant-sign-in-content" aria-labelledby="enrol-title">
        <h1 id="enrol-title">{t("Enrol this phone")}</h1>
        {label ? (
          <>
            <p className="merchant-intro">{t("The Owner added this phone for {name}. After you tap the button, your PIN works on this phone.", { name: label })}</p>
            <form action={enrolByLink.bind(null, token)}>
              <button type="submit" className="btn primary">{t("Enrol this phone")}</button>
            </form>
            <p className="merchant-note">{t("iPhone? Open Stockvia from the home screen and type the code the Owner sees instead: the installed app does not share this browser's sign-in.")}</p>
          </>
        ) : (
          <>
            <p className="merchant-access-status" role="status">{t("This link has expired or was already used. Ask the Owner for a new one.")}</p>
            <Link className="merchant-return" href="/sign-in/staff">{t("Staff sign-in")}</Link>
          </>
        )}
      </section>
    </main>
  );
}
