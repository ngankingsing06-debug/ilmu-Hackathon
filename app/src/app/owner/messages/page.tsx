import { MAX_MESSAGE_LENGTH } from "../../../packages/screens/index";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { MessagesFlow } from "../../../ui/owner/messages-flow";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { translate } from "../../../ui/locale";
import { appStore } from "../../store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { editMessage, markSent, skipMessage, switchMessage } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Messages to send (pic/05 screen 3) and the send flow (pic/06 screens 1–2). Nothing is sent by the system.
export default async function OwnerMessagesPage() {
  await requireRole("owner");
  const owner = (await appStore()).owner();
  const language = await currentLanguage();
  // Messages to Suppliers are written in the language the Owner reads (r2, n6).
  if ((await owner.language()) !== language) await owner.setLanguage(language);
  const [locale, all, tracking] = await Promise.all([currentLanguage(), owner.messages(), owner.tracking()]);
  // Only Returns are sent from here: orders go out from Ready to order (build review r3).
  const messages = { ...all, messages: all.messages.filter((m) => m.kind === "return"), quotesNotApplied: false };
  const sent = tracking.sentTonight;
  const waiting = messages.messages.length;
  const subtitle = sent === 0 ? waiting > 0 ? translate(locale, "Drafts ready to review") : undefined
    : translate(locale, waiting === 0 ? "{sent} sent tonight · nothing left" : "{sent} sent tonight · {waiting} still to send", { sent, waiting });

  return (
    <main className="owner-planning">
      <PageHeader title="Messages to send" subtitle={subtitle} back="/owner/orders?view=returns" />
      <EveningSteps at={4} />
      <div className="page detail-messages">
        <MessagesFlow initial={messages} maxLength={MAX_MESSAGE_LENGTH} edit={editMessage} toggle={switchMessage} markSent={markSent} skip={skipMessage} />
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
