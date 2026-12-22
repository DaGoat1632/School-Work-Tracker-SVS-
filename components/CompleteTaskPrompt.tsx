"use client";

import { taskAwaitingCompleteConfirm } from "@/lib/studySessions";
import { useStore } from "@/lib/store";

export function CompleteTaskPrompt() {
  const { state, confirmTaskComplete, dismissCompletePrompt } = useStore();
  if (state.sessionDonePromptId) return null;
  const task = taskAwaitingCompleteConfirm(state);
  if (!task) return null;

  return (
    <div className="hw-remove-overlay">
      <div className="hw-remove-overlay-bg" aria-hidden />
      <div className="hw-remove-modal" role="dialog" aria-labelledby="complete-task-title">
        <p id="complete-task-title" className="hw-remove-title">
          Mark {task.title} complete?
        </p>
        <div className="hw-remove-actions">
          <button type="button" className="hw-keep" onClick={() => dismissCompletePrompt(task.id)}>
            Not yet
          </button>
          <button
            type="button"
            className="hw-yes-remove"
            onClick={() => confirmTaskComplete(task.id)}
          >
            Yes, mark complete
          </button>
        </div>
      </div>
    </div>
  );
}
