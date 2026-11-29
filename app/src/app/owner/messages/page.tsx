import { MAX_MESSAGE_LENGTH } from "../../../packages/screens/index";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { MessagesFlow } from "../../../ui/owner/messages-flow";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { demoStore } from "../../demo-store";
import { requireRole } from "../../session";
import { editMessage, markSent, skipMessage, switchMessage } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Messages to send (pic/05 screen 3) and the send flow (pic/06 screens 1–2). Nothing is sent by the system.
export default async function OwnerMessagesPage() {
  await requireRole("owner");
  const owner = (await demoStore()).owner();
  const [messages, tracking] = await Promise.all([owner.messages(), owner.tracking()]);
  const sent = tracking.sentTonight;
  const waiting = messages.messages.length;
  const subtitle = sent === 0 ? "Drafted by RotiPilot · nothing sent yet" : `${sent} sent tonight · ${waiting === 0 ? "nothing left" : `${waiting} still to send`}`;

  return (
    <main>
      <PageHeader title="Messages to send" subtitle={subtitle} back="/owner/buy" />
      <EveningSteps at={3} />
      <div className="page">
        <MessagesFlow initial={messages} maxLength={MAX_MESSAGE_LENGTH} edit={editMessage} toggle={switchMessage} markSent={markSent} skip={skipMessage} />
      </div>
      <TabBar role="owner" active="/owner/bake-plan" ready={OWNER_READY} />
    </main>
  );
}
