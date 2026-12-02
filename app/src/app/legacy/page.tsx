import { Icon } from "../../ui/icons";
import { RoleChoice } from "../../ui/role-choice";
import { chooseRole } from "../actions";
import { IDLE_MS } from "../demo-store";

// Demo store entry (pic/07 screen 1): no login, pick a role.
export default async function EntryPage({ searchParams }: { searchParams: Promise<{ busy?: string; expired?: string }> }) {
  const { busy, expired } = await searchParams;
  return (
    <main className="page entry">
      <div>
        <h1 className="title">Try RotiPilot</h1>
        <p className="caption">A sample bakery in Penang · about 3 minutes</p>
      </div>
      {busy && (
        <p className="card amber body-text" role="status">
          Every sample bakery is in use by other visitors right now. If you had started, your progress is saved. Tap a role again in a
          minute: a place opens when one is left alone for {Math.round(IDLE_MS / 60_000) || 1} minute{Math.round(IDLE_MS / 60_000) > 1 ? "s" : ""}.
        </p>
      )}
      {expired && !busy && (
        <p className="card body-text" role="status">
          This visit has ended (the demo restarted or a long break). Pick a role to start a fresh sample bakery.
        </p>
      )}
      <RoleChoice choose={chooseRole} />
      <section className="card white">
        <h2 className="heading" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Icon name="info" size={16} />
          What&apos;s different here
        </h2>
        <ul className="caption" style={{ listStyle: "none", marginTop: 8, display: "grid", gap: 6 }}>
          <li>· Shops, suppliers and prices are made up.</li>
          <li>· No WhatsApp message is ever sent.</li>
          <li>· This browser gets its own copy: Reset only clears yours, and it resets every hour.</li>
          <li>· Staff and owner share it in this browser: come back here to switch role.</li>
        </ul>
      </section>
      <div className="entry-login">
        <button type="button" className="btn quiet" disabled aria-describedby="login-note">
          I work at a bakery · log in
        </button>
        <p id="login-note" className="caption" style={{ textAlign: "center" }}>
          Real shop login is not in this demo yet.
        </p>
      </div>
    </main>
  );
}
