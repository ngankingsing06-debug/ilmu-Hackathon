import Link from "next/link";
import { currentStaffName, DEMO_STAFF, requireRole, staffPath } from "../../session";
import { switchStaff } from "../actions";

export const dynamic = "force-dynamic";

// Shared phone: pick who is working (interaction-design §4). Real shops add the PIN (later ticket).
export default async function SwitchStaffPage({ searchParams }: { searchParams: Promise<{ back?: string }> }) {
  await requireRole("staff");
  const current = await currentStaffName();
  const { back: asked } = await searchParams;
  const back = staffPath(asked);
  const idle = asked !== undefined;
  return (
    <main className="page">
      <h1 className="title" style={{ textAlign: "center", marginTop: 24 }}>Who&apos;s working?</h1>
      {idle && (
        <p className="caption" role="status" style={{ textAlign: "center" }}>
          The phone was left for 10 minutes. Pick your name to carry on where you were.
        </p>
      )}
      <div className="chips" style={{ justifyContent: "center" }}>
        {DEMO_STAFF.map((n) => (
          <form key={n} action={switchStaff.bind(null, n, back)}>
            <button type="submit" className="chip-select" aria-pressed={n === current}>
              {n}
            </button>
          </form>
        ))}
      </div>
      <p className="caption" style={{ textAlign: "center" }}>In a real shop each person also types their PIN.</p>
      <Link href={back} className="btn quiet">
        Cancel · keep {current}
      </Link>
    </main>
  );
}
