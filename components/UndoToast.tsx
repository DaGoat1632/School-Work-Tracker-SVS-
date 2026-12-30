"use client";

import { useStore } from "@/lib/store";

export function UndoToast() {
  const { undoToast, statusToast, undo } = useStore();
  if (undoToast) {
    return (
      <div className="undo-toast" role="status">
        <p>{undoToast}</p>
        <button type="button" onClick={undo}>
          Undo
        </button>
      </div>
    );
  }
  if (!statusToast) return null;
  return (
    <div className="undo-toast" role="status">
      <p>{statusToast}</p>
    </div>
  );
}
