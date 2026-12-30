"use client";

import { useStore } from "@/lib/store";
import type { FixedEvent, Task } from "@/lib/types";

function taskLine(task: Task): string {
  return `${task.title} · ${task.type} · ${task.estimatedMinutes} min`;
}

function eventLine(event: FixedEvent): string {
  return `${event.title} · ${event.startTime}–${event.endTime}`;
}

export function TabConflictDialog() {
  const { conflict, keepConflict } = useStore();
  if (!conflict) return null;
  const thisLine =
    conflict.kind === "task" ? taskLine(conflict.thisTab as Task) : eventLine(conflict.thisTab as FixedEvent);
  const otherLine =
    conflict.kind === "task" ? taskLine(conflict.otherTab as Task) : eventLine(conflict.otherTab as FixedEvent);

  return (
    <div className="hw-remove-overlay">
      <div className="hw-remove-overlay-bg" aria-hidden />
      <div className="hw-remove-modal" role="dialog" aria-labelledby="tab-conflict-title">
        <p id="tab-conflict-title" className="hw-remove-title">
          This was also changed in another tab
        </p>
        <p className="hw-remove-body">Which version do you want to keep?</p>
        <p className="conflict-version">
          <strong>This tab</strong>
          {thisLine}
        </p>
        <p className="conflict-version">
          <strong>Other tab</strong>
          {otherLine}
        </p>
        <div className="hw-remove-actions">
          <button type="button" className="btn work" onClick={() => keepConflict("thisTab")}>
            Keep this tab
          </button>
          <button type="button" className="btn ghost" onClick={() => keepConflict("otherTab")}>
            Keep the other tab
          </button>
        </div>
      </div>
    </div>
  );
}
