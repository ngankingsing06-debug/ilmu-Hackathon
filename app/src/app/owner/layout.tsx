import type { ReactNode } from "react";
import { ASSISTANT_PAGES } from "../../packages/screens/assistant";
import { ForegroundBeacon } from "../../ui/foreground-beacon";
import { Notifications } from "../../ui/owner/notifications";
import { IlmuAssistant } from "../../ui/owner/ilmu-assistant";
import { applyIlmuChange, ilmuAskQuotes, ilmuQuotePreview, planWithIlmu, reportWithIlmu, runIlmuStep } from "./ilmu-actions";
import "./refinement.css";
import "./ilmu.css";

const pageTitles = Object.fromEntries(Object.entries(ASSISTANT_PAGES).map(([key, [, title]]) => [key, title]));

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <IlmuAssistant enabled={Boolean(process.env.ILMU_API_KEY?.trim())} pageTitles={pageTitles} plan={planWithIlmu} runStep={runIlmuStep} apply={applyIlmuChange} quotePreview={ilmuQuotePreview} askQuotes={ilmuAskQuotes} report={reportWithIlmu}>
      {children}<Notifications /><ForegroundBeacon />
    </IlmuAssistant>
  );
}
