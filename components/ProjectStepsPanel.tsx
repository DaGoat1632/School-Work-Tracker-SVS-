"use client";

import { formatDuration } from "@/lib/format";
import { stepProgress } from "@/lib/projectSteps";
import { formatStepDueDay } from "@/lib/time";
import type { ProjectStep } from "@/lib/types";

export function ProjectStepsPanel({
  steps,
  onToggle,
  now,
}: {
  steps: ProjectStep[];
  onToggle: (stepId: string) => void;
  now?: Date;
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
      <ul className="project-progress-steps">
        {steps.map((step) => (
          <li key={step.id} className={`project-progress-step ${step.completed ? "done" : ""}`}>
            <input
              type="checkbox"
              className="round-check"
              checked={step.completed}
              onChange={() => onToggle(step.id)}
              aria-label={`Mark ${step.title} done`}
            />
            <div className="project-progress-body">
              <p className="project-progress-title">
                <span>{step.title}</span>
                <span className="project-progress-mins">{step.estimatedMinutes} min</span>
              </p>
              <span className="project-progress-date">{formatStepDueDay(step.dueAt, today)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
