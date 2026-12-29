"use client";

import { uid } from "@/lib/time";
import { alignStepMinutes, clampStepsBeforeDue } from "@/lib/projectSteps";
import type { ProjectStep } from "@/lib/types";

function toDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ProjectStepsEditor({
  steps,
  dueAt,
  totalMinutes,
  onChange,
}: {
  steps: ProjectStep[];
  dueAt: string;
  totalMinutes: number;
  onChange: (steps: ProjectStep[]) => void;
}) {
  const sum = steps.reduce((acc, step) => acc + (step.estimatedMinutes || 0), 0);

  function commit(next: ProjectStep[]) {
    onChange(clampStepsBeforeDue(alignStepMinutes(next, totalMinutes), dueAt));
  }

  return (
    <section className="project-steps">
      <div className="project-steps-head">
        <p className="label">Project steps</p>
        <p className="hint">
          {sum} of {totalMinutes} min · due dates stay before the final due
        </p>
      </div>
      <ol className="project-step-list">
        {steps.map((step, index) => (
          <li key={step.id} className="project-step-row">
            <span className="project-step-index">{index + 1}</span>
            <input
              className="project-step-name"
              value={step.title}
              aria-label={`Step ${index + 1} name`}
              onChange={(event) =>
                onChange(
                  steps.map((item) =>
                    item.id === step.id ? { ...item, title: event.target.value } : item,
                  ),
                )
              }
            />
            <input
              type="datetime-local"
              value={toDateTimeLocal(step.dueAt)}
              aria-label={`${step.title} due`}
              onChange={(event) =>
                onChange(
                  clampStepsBeforeDue(
                    steps.map((item) =>
                      item.id === step.id
                        ? { ...item, dueAt: new Date(event.target.value).toISOString() }
                        : item,
                    ),
                    dueAt,
                  ),
                )
              }
            />
            <input
              type="number"
              min={15}
              step={5}
              value={step.estimatedMinutes}
              aria-label={`${step.title} minutes`}
              onChange={(event) =>
                commit(
                  steps.map((item) =>
                    item.id === step.id
                      ? { ...item, estimatedMinutes: Number(event.target.value) || 15 }
                      : item,
                  ),
                )
              }
            />
            <div className="project-step-move">
              <button
                type="button"
                className="btn secondary"
                disabled={index === 0}
                aria-label={`Move ${step.title} up`}
                onClick={() => {
                  if (index === 0) return;
                  const next = [...steps];
                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                  onChange(next);
                }}
              >
                Up
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={index === steps.length - 1}
                aria-label={`Move ${step.title} down`}
                onClick={() => {
                  if (index === steps.length - 1) return;
                  const next = [...steps];
                  [next[index + 1], next[index]] = [next[index], next[index + 1]];
                  onChange(next);
                }}
              >
                Down
              </button>
              <button
                type="button"
                className="btn secondary"
                aria-label={`Remove ${step.title}`}
                disabled={steps.length <= 1}
                onClick={() => commit(steps.filter((item) => item.id !== step.id))}
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn secondary"
        onClick={() =>
          onChange(
            clampStepsBeforeDue(
              [
                ...steps,
                {
                  id: uid(),
                  title: `Step ${steps.length + 1}`,
                  dueAt,
                  estimatedMinutes: 15,
                  completed: false,
                },
              ],
              dueAt,
            ),
          )
        }
      >
        + Add step
      </button>
    </section>
  );
}
