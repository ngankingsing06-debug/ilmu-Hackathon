import { currentLanguage } from "../../app/language";
import { translate } from "../locale";

/**
 * The steps above the Owner's replenishment, purchase and Ready to order screens: Replenish, Buy, Ready to
 * order. The agent asks the Suppliers from Buy (the limits are part of it), and Messages sends only Returns, so
 * it shows no step. `at` 3 is the limits page, part of Buy.
 */
export async function EveningSteps({ at: step }: { at: 1 | 2 | 3 | 4 }) {
  const locale = await currentLanguage();
  if (step === 4) return null;
  const steps = ["Replenish", "Buy", "Ready to order"];
  const at = step === 3 ? 2 : step;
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
