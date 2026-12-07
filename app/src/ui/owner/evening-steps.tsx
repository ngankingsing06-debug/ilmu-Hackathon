import { currentLanguage } from "../../app/language";
import { translate } from "../locale";
import { Icon } from "../icons";

/**
 * The steps above the Owner's restock, Buy and Review order screens, in plain words (user 2026-12-07:
 * "不要用 replenishment 改成 restock"): Restock, Buy, Review order. A numbered circle each, joined by a line; a
 * done step shows a tick. The agent asks the Suppliers from Buy (the limits are part of it), and Messages sends
 * only Returns, so it shows no step. `at` 3 is the limits page, part of Buy.
 */
export async function EveningSteps({ at: step }: { at: 1 | 2 | 3 | 4 }) {
  const locale = await currentLanguage();
  if (step === 4) return null;
  const steps = ["Restock", "Buy", "Review order"];
  const at = step === 3 ? 2 : step;
  return (
    <ol className="steps step-dots" aria-label={translate(locale, "Tonight's steps")}>
      {steps.map((s, i) => (
        <li key={s} className={i + 1 < at ? "done" : undefined} aria-current={i + 1 === at ? "step" : undefined}>
          <span className="step-num" aria-hidden="true">{i + 1 < at ? <Icon name="check" size={14} stroke={2.5} /> : i + 1}</span>
          <span className="step-label">{translate(locale, s)}</span>
        </li>
      ))}
    </ol>
  );
}
