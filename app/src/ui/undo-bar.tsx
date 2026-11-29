"use client";

/** Black bar above the bottom button for 6 s after a decision (DESIGN.md §4). */
export function UndoBar({ text, onUndo, saving = false }: { text: string; onUndo: () => void; saving?: boolean }) {
  return (
    <div className="undo-bar" role="status">
      <span>{text}</span>
      {/* Once the save is on its way, Undo could no longer stop it. */}
      <button type="button" onClick={onUndo} disabled={saving}>
        {saving ? "Saving…" : "Undo"}
      </button>
    </div>
  );
}
