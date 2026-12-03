import { currentLanguage } from "../../app/language";
import { translate } from "../locale";

/** Three steps above the Owner's replenishment, purchase and draft screens. */
export async function EveningSteps({ at }: { at: 1 | 2 | 3 }) {
  const locale = await currentLanguage();
  const steps = ["Replenish", "Buy", "Messages"];
  return (
    <ol className="steps three" aria-label={translate(locale, "Tonight's steps")}>
      {steps.map((s, i) => (
        <li key={s} className={i + 1 < at ? "done" : undefined} aria-current={i + 1 === at ? "step" : undefined}>
          {i + 1} · {translate(locale, s)}
        </li>
      ))}
    </ol>
  );
}
