"use client";

import { SubtaskDropdown } from "@/components/SubtaskDropdown";
import { TaskProgress } from "@/components/TaskProgress";
import { plannedBlockLine } from "@/lib/plannedWork";
import { sessionProgress } from "@/lib/studySessions";
import { useStore } from "@/lib/store";
import type { StudySession, Task } from "@/lib/types";

export function HomeworkSessionList({
  task,
  sessions,
  now,
}: {
  task: Task;
  sessions: StudySession[];
  now: Date;
}) {
  const { clickSessionDone } = useStore();
  const progress = sessionProgress(task, sessions);
  const doneLabel =
    progress.totalCount > 0
      ? `${progress.doneCount} of ${progress.totalCount} ${progress.totalCount === 1 ? "session" : "sessions"} done`
      : "No sessions yet";

  return (
    <div className="project-progress">
      <TaskProgress
        doneLabel={doneLabel}
        remainingMinutes={progress.remainingMinutes}
        percent={progress.percent}
      />
      {sessions.length > 0 && (
        <SubtaskDropdown count={sessions.length} noun="session">
          <ul className="project-progress-steps">
            {sessions.map((session) => {
              const done = session.completed;
              return (
                <li
                  key={session.id}
                  className={`project-progress-step hw-session-row ${done ? "done" : ""}`}
                >
                  <button
                    type="button"
                    className="schedule-done"
                    aria-label={done ? `Mark ${task.title} session not done` : `Mark ${task.title} session done`}
                    aria-pressed={done}
                    onClick={() => clickSessionDone(session.id)}
                  >
                    <span className={`round-check ${done ? "on" : ""}`} aria-hidden />
                    {done ? "Undo" : "Done"}
                  </button>
                  <p className="hw-session-line">{plannedBlockLine(task.title, session, now)}</p>
                </li>
              );
            })}
          </ul>
        </SubtaskDropdown>
      )}
    </div>
  );
}
