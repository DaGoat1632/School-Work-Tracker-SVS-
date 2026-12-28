"use client";

import { useStore } from "@/lib/store";

export function UndoToast() {
  const { removedUndoTitle, undoRemove } = useStore();
  if (!removedUndoTitle) return null;

  return (
    <div className="undo-toast" role="status">
      <p>
        Removed <strong>{removedUndoTitle}</strong>
      </p>
      <button type="button" onClick={undoRemove}>
        Undo
      </button>
    </div>
  );
}
