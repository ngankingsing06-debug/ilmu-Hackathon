import Link from "next/link";
import { redirect } from "next/navigation";
import { RoleChoice } from "../ui/role-choice";
import { translate } from "../ui/locale";
import { chooseRole } from "./actions";
import { IDLE_MS } from "./demo-store";
import { currentLanguage } from "./language";
import { appMode } from "./mode";
import { currentRole, staffSignInChoices } from "./session";
import "./landing.css";

export default async function EntryPage({ searchParams }: { searchParams: Promise<{ busy?: string; expired?: string }> }) {
  if (appMode(process.env) === "shop") {
    // The real shop has no demo roles: home if signed in, else the sign-in for this device.
    const role = await currentRole();
    redirect(role ? `/${role}` : (await staffSignInChoices()).enrolled ? "/sign-in/staff" : "/sign-in/owner");
  }
  const [{ busy, expired }, locale] = await Promise.all([searchParams, currentLanguage()]);
  const idleMinutes = Math.max(1, Math.round(IDLE_MS / 60_000));

  return (
    <main className="stockvia-landing">
      <a className="landing-skip" href="#try-stockvia">{translate(locale, "Skip to demo roles")}</a>
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <h1 id="landing-title">
            <span>{translate(locale, "Smarter insights.")}</span>{" "}
            <span>{translate(locale, "Better business.")}</span>
          </h1>
          <p>
            <span>{translate(locale, "Turn sales and inventory data into smarter decisions")}</span>{locale === "zh" ? "" : " "}
            <span>{translate(locale, "for baking ingredient retailers and wholesalers.")}</span>
          </p>
        </div>
      </section>

      <section className="landing-access" aria-labelledby="try-stockvia">
        {(busy || expired) && (
          <p className="landing-status" role="status">
            {busy
              ? translate(locale, "Every sample shop is in use. Try again shortly. Idle shops free up after {count} min.", { count: idleMinutes })
              : translate(locale, "This demo session has ended. Choose a role to open a fresh sample shop.")}
          </p>
        )}
        <div className="landing-access-label">
          <h2 id="try-stockvia" tabIndex={-1}>{translate(locale, "Try Stockvia")}</h2>
          <p>{translate(locale, "Choose a role to explore the sample shop.")}</p>
        </div>
        <RoleChoice choose={chooseRole} />
        <p className="landing-demo-note">
          {translate(locale, "This demo uses fictional shop data and simulates WhatsApp messages.")}
          {" "}
          {translate(locale, "Sample data resets hourly. You can also reset this browser’s demo session.")}
          {" "}<Link className="landing-merchant-link" href="/sign-in/owner">{translate(locale, "Merchant sign-in")}</Link>
        </p>
      </section>
    </main>
  );
}
