"use client";

import { duplicateTaskMessage } from "@/lib/duplicateTask";
import type { Task } from "@/lib/types";

export function DuplicateTaskModal({
  existing,
  now = new Date(),
  onCancel,
  onView,
  onAddAnyway,
}: {
  existing: Task;
  now?: Date;
  onCancel: () => void;
  onView: () => void;
  onAddAnyway: () => void;
}) {
  return (
    <div className="hw-remove-overlay">
      <button type="button" className="hw-remove-overlay-bg" aria-label="Cancel" onClick={onCancel} />
      <div className="hw-remove-modal" role="dialog" aria-labelledby="duplicate-task-title" aria-modal="true">
        <p id="duplicate-task-title" className="hw-remove-title">
          {duplicateTaskMessage(existing, now)}
        </p>
        <div className="hw-remove-actions three">
          <button type="button" className="hw-keep" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="hw-keep" onClick={onView}>
            View existing
          </button>
          <button type="button" className="hw-yes-remove" onClick={onAddAnyway}>
            Add anyway
          </button>
        </div>
      </div>
    </div>
  );
}
