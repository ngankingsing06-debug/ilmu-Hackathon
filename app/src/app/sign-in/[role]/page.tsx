import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../ui/locale";
import { SignInForm } from "../../../ui/sign-in-form";
import { currentLanguage } from "../../language";
import { ownerSignIn, staffSignIn } from "../actions";
import "../sign-in.css";

export default async function MerchantSignInPage({ params }: { params: Promise<{ role: string }> }) {
  const [{ role }, locale] = await Promise.all([params, currentLanguage()]);
  if (role !== "owner" && role !== "staff") notFound();
  const owner = role === "owner";
  const t = (key: string) => translate(locale, key);
  return (
    <main className="merchant-sign-in">
      <div className="merchant-sign-in-art" aria-hidden="true"><span className="brand-mark" /></div>
      <section className="merchant-sign-in-content" aria-labelledby="sign-in-title">
        <Link className="merchant-return" href="/">{t("Back to Stockvia")}</Link>
        <nav className="merchant-role-nav" aria-label={t("Merchant sign-in")}>
          <Link href="/sign-in/owner" aria-current={owner ? "page" : undefined}>{t("Owner")}</Link>
          <Link href="/sign-in/staff" aria-current={owner ? undefined : "page"}>{t("Staff")}</Link>
        </nav>
        <h1 id="sign-in-title">{t(owner ? "Owner sign-in" : "Staff sign-in")}</h1>
        <p className="merchant-intro">{t(owner ? "Use your store’s phone number and password." : "Use your four-digit PIN on a registered store device.")}</p>
        <p id="merchant-access-status" className="merchant-access-status">
          {t(owner ? "Merchant sign-in is unavailable in this deployment." : "This device is not registered for staff sign-in. Ask your store owner for access.")}
          {" "}{t("Use the demo to explore without credentials.")}
        </p>
        <SignInForm key={role} role={role} authenticate={owner ? ownerSignIn : staffSignIn} />
        <Link className="merchant-demo" href="/#try-stockvia">{t("Try Demo")}</Link>
      </section>
    </main>
  );
}
