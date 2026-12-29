"use client";

import Link from "next/link";
import { OverflowFix } from "@/components/OverflowFix";
import { useStore } from "@/lib/store";
import { explainUnscheduled } from "@/lib/plannedWork";
import type { AiStudyPlan, Task } from "@/lib/types";
import { isExamType } from "@/lib/freeWindows";
import type { NoTimeReason } from "@/lib/placeStudyPlan";

function dueDay(task: Task): string {
  return new Date(task.dueAt).toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function sessionWhen(session: { day: string; date: string; dateKey?: string }): string {
  if (session.dateKey) {
    const date = new Date(`${session.dateKey}T12:00:00`);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString([], {
        weekday: "long",
        month: "short",
        day: "numeric",
      });
    }
  }
  return `${session.day} ${session.date}`.trim();
}

export function StudyPlanOverlay({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="plan-overlay" role="dialog" aria-modal="true">
      <button type="button" className="plan-overlay-bg" aria-label="Close" onClick={onClose} />
      <div className="plan-overlay-card">{children}</div>
    </div>
  );
}

export function StudyPlanModal({
  task,
  plan,
  stale = false,
  regenerating = false,
  onRegenerate,
  onAdd,
  onClose,
}: {
  task: Task;
  plan: AiStudyPlan;
  stale?: boolean;
  regenerating?: boolean;
  onRegenerate?: () => void;
  onAdd?: () => void;
  onClose: () => void;
}) {
  const exam = isExamType(task.type);
  const subject = task.className || "General";
  const { state } = useStore();
  const overflow = explainUnscheduled(task, state);

  return (
    <StudyPlanOverlay onClose={onClose}>
      <div className="plan-card">
        <div className="plan-modal-head">
          <p className="plan-modal-kicker">Your study plan is ready</p>
          <p className="plan-modal-sub">
            {task.title} · {subject} · due {dueDay(task)}
          </p>
        </div>
        <div className="p-5">
          {stale && (
            <div className="home-warn mb-3 flex flex-wrap items-center justify-between gap-2">
              <span>This plan is out of date</span>
              {onRegenerate && (
                <button
                  type="button"
                  className="btn work"
                  onClick={onRegenerate}
                  disabled={regenerating}
                >
                  {regenerating ? "Planning..." : "Regenerate"}
                </button>
              )}
            </div>
          )}
          {!stale && overflow && (
            <div className="mb-3">
              <OverflowFix task={task} message={overflow} />
            </div>
          )}
          {!stale && !overflow && plan.warningMessage && (
            <div className="home-warn mb-3">⚠ {plan.warningMessage}</div>
          )}

          <ul>
            {plan.plan.map((session, index) => (
              <li key={`${session.dateKey ?? session.date}-${index}`} className="session-card">
                <p className="session-when">{sessionWhen(session)}</p>
                <p className="session-clock">
                  {session.startTime} – {session.endTime}
                  {session.duration ? ` · ${session.duration}` : ""}
                </p>
                <p className="session-focus">{session.focus}</p>
                {session.tip && <p className="session-tip">Tip: {session.tip}</p>}
              </li>
            ))}
          </ul>

          {exam && (
            <p className="mt-3 text-sm text-[var(--ink-soft)]">
              Night before: a short review to get ready, then rest.
            </p>
          )}
          {plan.encouragement && <p className="plan-encourage">{plan.encouragement}</p>}

          <div className="mt-5 flex flex-wrap gap-2">
            {onAdd ? (
              <>
                <button type="button" className="btn work" onClick={onAdd}>
                  Add to my schedule
                </button>
                <button type="button" className="btn secondary" onClick={onClose}>
                  Maybe later
                </button>
              </>
            ) : (
              <button type="button" className="btn work" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </StudyPlanOverlay>
  );
}

export function NoFreeTimeModal({
  task,
  reason,
  onClose,
}: {
  task: Task;
  reason?: NoTimeReason;
  onClose: () => void;
}) {
  const { state } = useStore();
  const overflow = explainUnscheduled(task, state);
  const message = overflow ?? reason?.message ?? `There is not enough open time before ${dueDay(task)}.`;
  return (
    <StudyPlanOverlay onClose={onClose}>
      <div className="plan-card p-5">
        <p className="text-lg">Task saved</p>
        <p className="mt-1 text-sm text-[var(--ink-soft)]">{task.title} is in your homework list</p>
        <div className="mt-4">
          <OverflowFix task={task} message={message} />
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {reason?.cause === "activity" ? (
            <Link href="/activities" className="btn secondary" onClick={onClose}>
              Go to Activities
            </Link>
          ) : null}
          <button type="button" className="btn secondary" onClick={onClose}>
            OK, got it
          </button>
        </div>
      </div>
    </StudyPlanOverlay>
  );
}

export function PlanFallbackModal({ task, onClose }: { task: Task; onClose: () => void }) {
  return (
    <StudyPlanOverlay onClose={onClose}>
      <div className="plan-card p-5 text-center">
        <p className="fallback-check" aria-hidden>
          ✓
        </p>
        <p className="text-lg">Task saved!</p>
        <p className="mt-1 text-sm">{task.title} added to your homework list</p>
        <p className="mt-2 text-xs text-[var(--ink-soft)]">Open Homework to plan it</p>
        <Link href="/homework" className="btn work mt-5 inline-block" onClick={onClose}>
          Go to Homework
        </Link>
      </div>
    </StudyPlanOverlay>
  );
}

