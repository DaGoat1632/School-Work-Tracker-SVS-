"use client";

import { SubtaskDropdown } from "@/components/SubtaskDropdown";
import { TaskProgress } from "@/components/TaskProgress";
import { plannedBlockLine, visibleStudySessions } from "@/lib/plannedWork";
import { stepProgress } from "@/lib/projectSteps";
import { formatStepDueDay } from "@/lib/time";
import { useStore } from "@/lib/store";
import type { ProjectStep, StudySession } from "@/lib/types";

export function ProjectStepsPanel({
  steps,
  onToggle,
  now,
  taskId,
  sessions = [],
}: {
  steps: ProjectStep[];
  onToggle: (stepId: string) => void;
  now?: Date;
  taskId: string;
  sessions?: StudySession[];
}) {
  const { clickSessionDone } = useStore();
  const progress = stepProgress(steps);
  const today = now ?? new Date();
  return (
    <div className="project-progress">
      <TaskProgress
        doneLabel={`${progress.doneSteps} of ${progress.totalSteps} ${progress.totalSteps === 1 ? "step" : "steps"} done`}
        remainingMinutes={progress.remainingMinutes}
        percent={progress.percent}
      />
      <SubtaskDropdown count={steps.length} noun="step">
        <ul className="project-progress-steps">
          {steps.map((step) => {
            const planned = visibleStudySessions(sessions, taskId, step.id);
            return (
              <li key={step.id} className={`project-progress-step ${step.completed ? "done" : ""}`}>
                <input
                  type="checkbox"
                  className="round-check"
                  checked={step.completed}
                  onChange={() => onToggle(step.id)}
                  aria-label={`Mark ${step.title} done`}
                />
                <div className="project-progress-main">
                  <div className="project-progress-body">
                    <p className="project-progress-title">
                      <span>{step.title}</span>
                      <span className="project-progress-mins">{step.estimatedMinutes} min</span>
                    </p>
                    <span className="project-progress-date">{formatStepDueDay(step.dueAt, today)}</span>
                  </div>
                  <SubtaskDropdown count={planned.length} noun="session">
                    <ul className="project-progress-steps">
                      {planned.map((session) => {
                        const done = session.completed;
                        return (
                          <li
                            key={session.id}
                            className={`project-progress-step hw-session-row ${done ? "done" : ""}`}
                          >
                            <button
                              type="button"
                              className="schedule-done"
                              aria-label={
                                done
                                  ? `Mark ${step.title} session not done`
                                  : `Mark ${step.title} session done`
                              }
                              aria-pressed={done}
                              onClick={() => clickSessionDone(session.id)}
                            >
                              <span className={`round-check ${done ? "on" : ""}`} aria-hidden />
                              {done ? "Undo" : "Done"}
                            </button>
                            <p className="hw-session-line">{plannedBlockLine(step.title, session, today)}</p>
                          </li>
                        );
                      })}
                    </ul>
                  </SubtaskDropdown>
                </div>
              </li>
            );
          })}
        </ul>
      </SubtaskDropdown>
    </div>
  );
}
