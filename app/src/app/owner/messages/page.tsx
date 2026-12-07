import { MAX_MESSAGE_LENGTH } from "../../../packages/screens/index";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { MessagesFlow } from "../../../ui/owner/messages-flow";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { translate } from "../../../ui/locale";
import { appStore } from "../../store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { editMessage, markSent, skipMessage, switchMessage, useComparison } from "../actions";
import { OWNER_READY } from "../tabs";
import { appMode } from "../../mode";

export const dynamic = "force-dynamic";

// Messages to send (pic/05 screen 3) and the send flow (pic/06 screens 1–2). Nothing is sent by the system.
export default async function OwnerMessagesPage() {
  await requireRole("owner");
  const owner = (await appStore()).owner();
  const language = await currentLanguage();
  // Messages to Suppliers are written in the language the Owner reads (r2, n6).
  if ((await owner.language()) !== language) await owner.setLanguage(language);
  const [locale, all, tracking] = await Promise.all([currentLanguage(), owner.messages(), owner.tracking()]);
  // The real shop sends only Returns from here: its orders go out from Ready to order (build review r3).
  const shop = appMode(process.env) === "shop";
  const messages = shop ? { ...all, messages: all.messages.filter((m) => m.kind === "return"), quotesNotApplied: false } : all;
  const summary = await owner.purchasing.summary();
  const sent = tracking.sentTonight;
  const waiting = messages.messages.length;
  const subtitle = sent === 0 ? waiting > 0 ? translate(locale, "Drafts ready to review") : undefined
    : translate(locale, waiting === 0 ? "{sent} sent tonight · nothing left" : "{sent} sent tonight · {waiting} still to send", { sent, waiting });

  return (
    <main className="owner-planning">
      <PageHeader title="Messages to send" subtitle={subtitle} back={shop ? "/owner/orders" : "/owner/quotes"} />
      <EveningSteps at={4} />
      <div className="page detail-messages">
        <MessagesFlow key={messages.quotesNotApplied ? "buy-step" : "quotes"} applyComparison={useComparison} initial={messages} summary={summary} deliverOn={summary ? (await owner.whatToBuy()).deliverOn : undefined} maxLength={MAX_MESSAGE_LENGTH} edit={editMessage} toggle={switchMessage} markSent={markSent} skip={skipMessage} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
