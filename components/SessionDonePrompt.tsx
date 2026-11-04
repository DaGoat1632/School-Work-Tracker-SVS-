"use client";

import { sessionAwaitingDoneChoice } from "@/lib/studySessions";
import { useStore } from "@/lib/store";

export function SessionDonePrompt() {
  const { state, toggleSessionCompleted, completeAllTaskSessions, dismissSessionDonePrompt } =
    useStore();
  const session = sessionAwaitingDoneChoice(state);
  if (!session) return null;
  const task = state.tasks.find((item) => item.id === session.taskId);
  const title = task?.title ?? "this homework";

  return (
    <div className="hw-remove-overlay">
      <div className="hw-remove-overlay-bg" aria-hidden />
      <div className="hw-remove-modal" role="dialog" aria-labelledby="session-done-title">
        <p id="session-done-title" className="hw-remove-title">
          Did you finish this session, or all {title} sessions?
        </p>
        <div className="session-done-actions">
          <button
            type="button"
            className="hw-yes-remove"
            onClick={() => toggleSessionCompleted(session.id)}
          >
            Only this session
          </button>
          <button
            type="button"
            className="hw-save"
            onClick={() => completeAllTaskSessions(session.taskId)}
          >
            All {title} sessions
          </button>
          <button type="button" className="hw-keep" onClick={() => dismissSessionDonePrompt()}>
            Go back
          </button>
        </div>
      </div>
    </div>
  );
}
