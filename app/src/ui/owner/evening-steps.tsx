import { currentLanguage } from "../../app/language";
import { translate } from "../locale";

/** Four steps above the Owner's replenishment, purchase, quotes and message screens. */
export async function EveningSteps({ at }: { at: 1 | 2 | 3 | 4 }) {
  const locale = await currentLanguage();
  const steps = ["Replenish", "Buy", "Quotes", "Messages"];
  return (
    <ol className="steps" aria-label={translate(locale, "Tonight's steps")}>
      {steps.map((s, i) => (
        <li key={s} className={i + 1 < at ? "done" : undefined} aria-current={i + 1 === at ? "step" : undefined}>
          {i + 1} · {translate(locale, s)}
        </li>
      ))}
    </ol>
  );
}
