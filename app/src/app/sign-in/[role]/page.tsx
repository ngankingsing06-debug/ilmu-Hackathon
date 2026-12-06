import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { translate, type Locale } from "../../../ui/locale";
import { SignInForm } from "../../../ui/sign-in-form";
import { ChoosePasswordForm, EnrolCodeForm, StaffPinForm } from "../../../ui/shop-sign-in";
import { currentLanguage } from "../../language";
import { appMode } from "../../mode";
import { sessionActor, staffSignInChoices } from "../../session";
import { choosePassword, enrolByCode, ownerSignIn, staffSignIn } from "../actions";
import "../sign-in.css";

export const dynamic = "force-dynamic";

export default async function MerchantSignInPage({ params }: { params: Promise<{ role: string }> }) {
  const [{ role }, locale] = await Promise.all([params, currentLanguage()]);
  if (role !== "owner" && role !== "staff") notFound();
  if (appMode(process.env) === "shop") return <ShopSignIn role={role} locale={locale} />;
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

/** The real shop (pic/stockvia-shop-4-purchasing.png, 14): Owner by phone and password, Staff by PIN on an enrolled device. */
async function ShopSignIn({ role, locale }: { role: "owner" | "staff"; locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const actor = await sessionActor();
  if (actor?.role === role && !actor.mustChangePassword) redirect(role === "owner" ? "/owner" : "/staff");
  const firstTime = role === "owner" && actor?.role === "owner" && actor.mustChangePassword;
  const owner = role === "owner";
  const choices = owner ? null : await staffSignInChoices();
  return (
    <main className="merchant-sign-in">
      <div className="merchant-sign-in-art" aria-hidden="true"><span className="brand-mark" /></div>
      <section className="merchant-sign-in-content" aria-labelledby="sign-in-title">
        <nav className="merchant-role-nav" aria-label={t("Merchant sign-in")}>
          <Link href="/sign-in/owner" aria-current={owner ? "page" : undefined}>{t("Owner")}</Link>
          <Link href="/sign-in/staff" aria-current={owner ? undefined : "page"}>{t("Staff")}</Link>
        </nav>
        {firstTime ? (
          <>
            <h1 id="sign-in-title">{t("First time")}</h1>
            <div className="merchant-first-time">
              <h2>{t("Choose your own password")}</h2>
              <p className="merchant-intro">{t("The team set a starting password today. Pick your own now; nobody else will know it.")}</p>
              <ChoosePasswordForm choose={choosePassword} />
            </div>
          </>
        ) : owner ? (
          <>
            <h1 id="sign-in-title">{t("Sign in")}</h1>
            <SignInForm role="owner" authenticate={ownerSignIn} />
            <p className="merchant-stays">{t("Stays signed in on this phone for 30 days.")}</p>
          </>
        ) : choices!.enrolled ? (
          <>
            <h1 id="sign-in-title">{t("Staff sign-in")}</h1>
            <StaffPinForm staff={choices!.staff} signIn={staffSignIn} />
          </>
        ) : (
          <>
            <h1 id="sign-in-title">{t("Staff sign-in")}</h1>
            <p className="merchant-access-status" role="status">{t("This phone is not enrolled for Staff sign-in yet. Ask the Owner to add your phone, then open their link and tap “Enrol this phone”.")}</p>
            <h2 className="merchant-subhead">{t("iPhone? Type the Owner's code in the installed app")}</h2>
            <EnrolCodeForm enrol={enrolByCode} />
          </>
        )}
        {owner && <p className="merchant-note">{t("Forgot it? The team resets it after calling you on this number. That signs out every device.")}</p>}
      </section>
    </main>
  );
}
