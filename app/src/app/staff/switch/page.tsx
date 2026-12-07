import { Text } from "../../../ui/language";
import Link from "next/link";
import { StaffPinForm } from "../../../ui/shop-sign-in";
import { currentStaffName, requireRole, staffPath, staffSignInChoices } from "../../session";
import { signOut, staffSignIn } from "../../sign-in/actions";
import "../../sign-in/sign-in.css";

export const dynamic = "force-dynamic";

// Shared phone: whoever takes over types their own PIN (interaction-design §4, ticket real-shop/02).
export default async function SwitchStaffPage({ searchParams }: { searchParams: Promise<{ back?: string }> }) {
  await requireRole("staff");
  const current = await currentStaffName();
  const { back: asked } = await searchParams;
  const back = staffPath(asked);
  const idle = asked !== undefined;
  const { staff } = await staffSignInChoices();
  return (
    <main className="page">
      <h1 className="title" style={{ textAlign: "center", marginTop: 24 }}><Text>{"Who's working?"}</Text></h1>
      {idle && <p className="caption" role="status" style={{ textAlign: "center" }}><Text>{"The phone was left for 10 minutes. Type your PIN to carry on."}</Text></p>}
      <div className="merchant-credentials"><StaffPinForm staff={staff} signIn={staffSignIn} /></div>
      <Link href={back} className="btn quiet">
        <Text values={{ name: current }}>{"Cancel · keep {name}"}</Text>
      </Link>
      <form action={signOut}><button type="submit" className="btn quiet"><Text>{"Sign out"}</Text></button></form>
    </main>
  );
}
