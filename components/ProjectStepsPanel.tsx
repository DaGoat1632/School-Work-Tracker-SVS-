"use client";

import { SubtaskDropdown } from "@/components/SubtaskDropdown";
import { formatDuration } from "@/lib/format";
import { plannedBlockLine, visibleStudySessions } from "@/lib/plannedWork";
import { stepProgress } from "@/lib/projectSteps";
import { formatStepDueDay } from "@/lib/time";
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
  const progress = stepProgress(steps);
  const today = now ?? new Date();
  return (
    <div className="project-progress">
      <div className="project-progress-meta">
        <span>
          {progress.doneSteps} of {progress.totalSteps} {progress.totalSteps === 1 ? "step" : "steps"} done
        </span>
        <span>{formatDuration(progress.remainingMinutes)} left</span>
      </div>
      <div className="project-progress-track" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${progress.percent}%` }} />
      </div>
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
                    <ul className="project-planned">
                      {planned.map((session) => (
                        <li key={session.id}>{plannedBlockLine(step.title, session, today)}</li>
                      ))}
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
