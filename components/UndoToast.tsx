"use client";

import { useStore } from "@/lib/store";

export function UndoToast() {
  const { undoToast, undo } = useStore();
  if (!undoToast) return null;

  return (
    <div className="undo-toast" role="status">
      <p>{undoToast}</p>
      <button type="button" onClick={undo}>
        Undo
      </button>
    </div>
  );
}
