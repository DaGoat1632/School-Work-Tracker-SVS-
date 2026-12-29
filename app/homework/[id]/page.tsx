"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ProjectStepsPanel } from "@/components/ProjectStepsPanel";
import { StudyPlanModal } from "@/components/StudyPlanModal";
import { SubtaskDropdown } from "@/components/SubtaskDropdown";
import { planFromStudySessions } from "@/lib/aiStudyPlan";
import { isExamType } from "@/lib/freeWindows";
import { isPlanStale } from "@/lib/planVersion";
import { planHoursForTask } from "@/lib/requestStudyPlan";
import { useStore } from "@/lib/store";
import { formatDue } from "@/lib/time";

export default function TaskDetailPage() {
  const params = useParams<{ id: string }>();
  const { state, addPlanToSchedule, saveAiPlan, clickSessionDone, toggleProjectStep } = useStore();
  const task = state.tasks.find((item) => item.id === params.id);
  const sessions = state.studySessions.filter((session) => session.taskId === params.id);
  const [busy, setBusy] = useState(false);
  const [showPlan, setShowPlan] = useState(false);

  if (!task) {
    return (
      <div className="card p-5 text-sm text-[var(--ink-soft)]">
        Task not found. <Link href="/homework">Back to homework</Link>
      </div>
    );
  }

  const viewPlan = planFromStudySessions(task, sessions) ?? task.aiPlan;
  const stale = isPlanStale(task.aiPlan);

  async function regenerate() {
    if (!task) return;
    setBusy(true);
    try {
      const result = await planHoursForTask({
        task,
        events: state.events,
        studySessions: state.studySessions,
        tasks: state.tasks,
      });
      if (result.blocked === "pastDue" || result.noWindows || !result.plan) return;
      saveAiPlan(task.id, result.plan);
      setShowPlan(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--ink-soft)]">
        {task.className || "General"} · Due {formatDue(task.dueAt)}
        {isExamType(task.type) ? " · 2h prep" : ""}
      </p>

      {task.steps && task.steps.length > 0 && (
        <section className="card p-5">
          <SubtaskDropdown count={task.steps.length} noun="step">
            <ProjectStepsPanel
              steps={task.steps}
              taskId={task.id}
              sessions={sessions}
              onToggle={(stepId) => toggleProjectStep(task.id, stepId)}
            />
          </SubtaskDropdown>
        </section>
      )}

      {stale && (
        <div className="home-warn flex flex-wrap items-center justify-between gap-2">
          <span>This plan is out of date</span>
          <button type="button" className="btn work" onClick={regenerate} disabled={busy}>
            {busy ? "Planning..." : "Regenerate"}
          </button>
        </div>
      )}

      {task.aiPlan ? (
        <button type="button" className="btn work" onClick={() => setShowPlan(true)}>
          View plan
        </button>
      ) : (
        <div className="card p-5 text-sm text-[var(--ink-soft)]">
          No study plan yet.
          <button type="button" className="btn work mt-3 block" onClick={regenerate} disabled={busy}>
            {busy ? "Building your plan..." : "Plan it"}
          </button>
        </div>
      )}

      {sessions.length > 0 && (
        <section className="card p-5">
          <SubtaskDropdown count={sessions.length} noun="session" label="Sessions">
            <ul className="mt-3 space-y-3">
              {sessions.map((session) => (
                <li key={session.id} className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="round-check"
                    checked={session.completed}
                    onChange={() => clickSessionDone(session.id)}
                    aria-label={`Mark ${session.focus} done`}
                  />
                  <div>
                    <p className="text-sm">
                      {session.day} {session.startTime} – {session.endTime}
                    </p>
                    <p className="text-xs text-[var(--ink-soft)]">{session.focus}</p>
                  </div>
                </li>
              ))}
            </ul>
          </SubtaskDropdown>
        </section>
      )}

      {task.aiPlan && (
        <button type="button" className="btn secondary" onClick={regenerate} disabled={busy}>
          {busy ? "Building your plan..." : "Regenerate plan"}
        </button>
      )}

      {showPlan && viewPlan && (
        <StudyPlanModal
          task={task}
          plan={viewPlan}
          stale={stale}
          regenerating={busy}
          onRegenerate={regenerate}
          onAdd={task.planAddedToSchedule ? undefined : () => addPlanToSchedule(task.id)}
          onClose={() => setShowPlan(false)}
        />
      )}
    </div>
  );
}
