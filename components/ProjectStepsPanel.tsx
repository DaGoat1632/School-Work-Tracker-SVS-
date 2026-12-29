"use client";

import { stepProgress } from "@/lib/projectSteps";
import { formatDue } from "@/lib/time";
import type { ProjectStep } from "@/lib/types";

export function ProjectStepsPanel({
  steps,
  onToggle,
}: {
  steps: ProjectStep[];
  onToggle: (stepId: string) => void;
}) {
  const progress = stepProgress(steps);
  return (
    <div className="project-progress">
      <div className="project-progress-meta">
        <span>
          {progress.percent}% · {progress.done}/{progress.total} min
        </span>
        <span>{progress.remainingMinutes} min left</span>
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
            <div>
              <p className="project-progress-title">{step.title}</p>
              <p className="project-progress-due">
                Due {formatDue(step.dueAt)} · {step.estimatedMinutes} min
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
