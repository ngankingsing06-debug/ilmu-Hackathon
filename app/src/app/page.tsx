import { redirect } from "next/navigation";
import { currentRole, staffSignInChoices } from "./session";

/** The entry: home if signed in, else the sign-in for this device (Staff on an enrolled one, else the Owner). */
export default async function EntryPage() {
  const role = await currentRole();
  redirect(role ? `/${role}` : (await staffSignInChoices()).enrolled ? "/sign-in/staff" : "/sign-in/owner");
}
