import { Text } from "../../../ui/language";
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
      <h1 className="title" style={{ textAlign: "center", marginTop: 24 }}><Text>{"Who's working?"}</Text></h1>
      {idle && (
        <p className="caption" role="status" style={{ textAlign: "center" }}><Text>{"The phone was left for 10 minutes. Pick your name to carry on where you were."}</Text>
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
      <p className="caption" style={{ textAlign: "center" }}><Text>{"In a real shop each person also types their PIN."}</Text></p>
      <Link href={back} className="btn quiet">
        <Text values={{ name: current }}>{"Cancel · keep {name}"}</Text>
      </Link>
    </main>
  );
}
