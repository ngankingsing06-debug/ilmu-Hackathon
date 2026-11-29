/** "1 · Bake plan  2 · Buy  3 · Messages" above the Owner's evening screens (pic/05). */
export function EveningSteps({ at }: { at: 1 | 2 | 3 }) {
  const steps = ["Bake plan", "Buy", "Messages"];
  return (
    <ol className="steps three" aria-label="Tonight's steps">
      {steps.map((s, i) => (
        <li key={s} className={i + 1 < at ? "done" : undefined} aria-current={i + 1 === at ? "step" : undefined}>
          {i + 1} · {s}
        </li>
      ))}
    </ol>
  );
}
