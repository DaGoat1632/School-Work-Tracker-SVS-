"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { HydrateGate } from "@/components/HydrateGate";
import { HomeworkSessionList } from "@/components/HomeworkSessionList";
import { ProjectStepsPanel } from "@/components/ProjectStepsPanel";
import { StudyPlanModal } from "@/components/StudyPlanModal";
import { planFromStudySessions } from "@/lib/aiStudyPlan";
import { isExamType } from "@/lib/freeWindows";
import { isPlanStale } from "@/lib/planVersion";
import { planHoursForTask } from "@/lib/requestStudyPlan";
import { OverflowFix } from "@/components/OverflowFix";
import { explainUnscheduled, visibleStudySessions } from "@/lib/plannedWork";
import { useStore } from "@/lib/store";
import { formatDue } from "@/lib/time";

export default function TaskDetailPage() {
  return (
    <HydrateGate>
      <TaskDetailBody />
    </HydrateGate>
  );
}

function TaskDetailBody() {
  const params = useParams<{ id: string }>();
  const { state, addPlanToSchedule, saveAiPlan, toggleProjectStep } = useStore();
  const [busy, setBusy] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const task = state.tasks.find((item) => item.id === params.id);
  const sessions = state.studySessions.filter((session) => session.taskId === params.id);

  if (!task) {
    return (
      <div className="card p-5 text-sm text-[var(--ink-soft)]">
        Task not found. <Link href="/homework">Back to homework</Link>
      </div>
    );
  }

  const viewPlan = planFromStudySessions(task, sessions) ?? task.aiPlan;
  const stale = isPlanStale(task.aiPlan);
  const overflow = explainUnscheduled(task, state);

  async function regenerate() {
    if (!task) return;
    setBusy(true);
    try {
      const result = await planHoursForTask({
        task,
        events: state.events,
        studySessions: state.studySessions,
        tasks: state.tasks,
        preferences: state.preferences,
        extraStudyMinutesByDate: state.extraStudyMinutesByDate,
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
          <ProjectStepsPanel
            steps={task.steps}
            taskId={task.id}
            sessions={sessions}
            onToggle={(stepId) => toggleProjectStep(task.id, stepId)}
          />
        </section>
      )}

      {overflow && <OverflowFix task={task} message={overflow} />}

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

      {(!task.steps || task.steps.length === 0) && (
        <section className="card p-5">
          <HomeworkSessionList
            task={task}
            sessions={visibleStudySessions(state.studySessions, task.id)}
            now={new Date()}
          />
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
