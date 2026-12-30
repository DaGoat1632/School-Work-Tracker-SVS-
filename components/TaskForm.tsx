"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DuplicateTaskModal } from "@/components/DuplicateTaskModal";
import { ProjectStepsEditor } from "@/components/ProjectStepsEditor";
import { IconMic } from "@/components/Icons";
import { useVoiceUi } from "@/components/VoiceAssistant";
import {
  NoFreeTimeModal,
  PlanFallbackModal,
  StudyPlanModal,
} from "@/components/StudyPlanModal";
import { canSaveDueAt, isDueDateTimePast, PAST_DUE_INPUT_MESSAGE } from "@/lib/due";
import { findDuplicateTask } from "@/lib/duplicateTask";
import { TASK_TYPES } from "@/lib/labels";
import { planFromStudySessions } from "@/lib/aiStudyPlan";
import { planHoursForTask } from "@/lib/requestStudyPlan";
import { isExamType } from "@/lib/freeWindows";
import { useStore } from "@/lib/store";
import type { NoTimeReason } from "@/lib/placeStudyPlan";
import { alignStepMinutes, clampStepsBeforeDue, suggestProjectSteps } from "@/lib/projectSteps";
import type { AiStudyPlan, Difficulty, ProjectStep, Task, TaskPriority, TaskType } from "@/lib/types";
import { toWallDateTime } from "@/lib/wallClock";

type SavePhase = "idle" | "saving" | "planning";
type AfterSave =
  | { kind: "plan"; task: Task; plan: AiStudyPlan }
  | { kind: "noTime"; task: Task; reason?: NoTimeReason }
  | { kind: "fallback"; task: Task };

const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

const PRIORITIES: { value: TaskPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function defaultDue(): string {
  const date = new Date();
  date.setDate(date.getDate() + 2);
  date.setHours(8, 0, 0, 0);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function pause(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

type PendingTask = {
  title: string;
  className: string;
  type: TaskType;
  dueAt: string;
  estimatedMinutes: number;
  difficulty: Difficulty;
  priority: TaskPriority;
  canSplit: boolean;
  steps?: ProjectStep[];
};

export function TaskForm() {
  const { addTask, saveAiPlan, addPlanToSchedule, state } = useStore();
  const router = useRouter();
  const voice = useVoiceUi();
  const savingRef = useRef(false);
  const [title, setTitle] = useState("");
  const [className, setClassName] = useState("");
  const [type, setType] = useState<TaskType>("homework");
  const [dueAt, setDueAt] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState(45);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [canSplit, setCanSplit] = useState(true);
  const [phase, setPhase] = useState<SavePhase>("idle");
  const [dots, setDots] = useState(1);
  const [afterSave, setAfterSave] = useState<AfterSave | null>(null);
  const [duplicate, setDuplicate] = useState<{ existing: Task; pending: PendingTask } | null>(null);
  const [steps, setSteps] = useState<ProjectStep[]>([]);
  const stepsTouched = useRef(false);

  useEffect(() => {
    if (phase !== "planning") {
      setDots(1);
      return;
    }
    const timer = window.setInterval(() => setDots((count) => (count % 3) + 1), 420);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (type !== "project" || !dueAt) return;
    const dueIso = toWallDateTime(dueAt);
    if (!Number.isFinite(new Date(dueIso).getTime())) return;
    if (!stepsTouched.current) {
      setSteps(
        suggestProjectSteps({
          dueAt: dueIso,
          estimatedMinutes: estimatedMinutes || 120,
        }),
      );
      return;
    }
    setSteps((current) =>
      clampStepsBeforeDue(alignStepMinutes(current, estimatedMinutes || 120), dueIso),
    );
  }, [type, dueAt, estimatedMinutes]);

  useEffect(() => {
    setDueAt((current) => current || defaultDue());
  }, []);

  const dueInvalid = Boolean(dueAt) && isDueDateTimePast(dueAt);

  async function savePending(pending: PendingTask) {
    if (savingRef.current) return;
    savingRef.current = true;
    setPhase("saving");
    await pause(400);

    let id = "";
    try {
      id = addTask({
        title: pending.title,
        className: pending.className,
        type: pending.type,
        dueAt: pending.dueAt,
        estimatedMinutes: pending.estimatedMinutes,
        difficulty: pending.difficulty,
        priority: pending.priority,
        canSplit: pending.canSplit,
        steps: pending.steps,
      });
    } catch (error) {
      console.error("Add task error:", error);
      savingRef.current = false;
      setPhase("idle");
      return;
    }
    if (!id) {
      savingRef.current = false;
      setPhase("idle");
      return;
    }
    const task: Task = {
      id,
      title: pending.title,
      className: pending.className,
      type: pending.type,
      dueAt: pending.dueAt,
      estimatedMinutes: pending.estimatedMinutes,
      remainingMinutes: pending.estimatedMinutes,
      difficulty: pending.difficulty,
      priority: pending.priority,
      canSplit: pending.canSplit,
      completed: false,
      createdAt: new Date().toISOString(),
    };

    setTitle("");
    setClassName("");
    setEstimatedMinutes(pending.type === "project" ? 120 : 45);
    stepsTouched.current = false;
    if (pending.type === "project") {
      setSteps([]);
    }
    if (pending.steps?.length) {
      savingRef.current = false;
      setPhase("idle");
      router.push("/homework");
      return;
    }
    setPhase("planning");

    try {
      const result = await planHoursForTask({
        task,
        events: state.events,
        studySessions: state.studySessions,
        tasks: [...state.tasks, task],
        preferences: state.preferences,
        extraStudyMinutesByDate: state.extraStudyMinutesByDate,
      });
      if (result.noWindows || !result.plan?.plan.length) {
        setAfterSave({ kind: "noTime", task, reason: result.reason });
        return;
      }
      saveAiPlan(id, result.plan);
      setAfterSave({
        kind: "plan",
        task: { ...task, aiPlan: result.plan, planAddedToSchedule: true },
        plan: result.plan,
      });
    } catch (error) {
      console.error("Plan generation error:", error);
      setAfterSave({ kind: "fallback", task });
    } finally {
      savingRef.current = false;
      setPhase("idle");
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (savingRef.current || phase !== "idle") return;
    if (!title.trim() || !dueAt) return;
    if (!canSaveDueAt(dueAt, new Date())) return;

    const exam = isExamType(type) || /\b(test|quiz|exam)\b/i.test(title);
    const minutes = Number.isFinite(estimatedMinutes) ? Math.max(10, estimatedMinutes) : exam ? 120 : 45;
    const dueIso = toWallDateTime(dueAt);
    const split = exam ? true : canSplit;
    const pending: PendingTask = {
      title: title.trim(),
      className: className.trim(),
      type,
      dueAt: dueIso,
      estimatedMinutes: minutes,
      difficulty,
      priority: exam ? (priority === "low" ? "medium" : priority) : priority,
      canSplit: split,
      steps:
        type === "project"
          ? clampStepsBeforeDue(alignStepMinutes(steps, minutes), dueIso)
          : undefined,
    };
    const existing = findDuplicateTask(state.tasks, pending);
    if (existing) {
      setDuplicate({ existing, pending });
      return;
    }
    await savePending(pending);
  }

  const busy = phase !== "idle";

  return (
    <div className="space-y-4">
      <button
        type="button"
        className="voice-box flex w-full items-center gap-3 text-left"
        aria-label="Talk to Schedi"
        onClick={() => voice.open()}
      >
        <span style={{ color: "var(--orange)" }}>
          <IconMic />
        </span>
        <span>
          <span className="block text-sm">Say it instead</span>
          <span className="mt-0.5 block text-xs text-[var(--ink-soft)]">
            Math homework due tomorrow, one hour
          </span>
        </span>
      </button>

      <form className="card p-5" onSubmit={onSubmit}>
        <label className="field" style={{ gridColumn: "1 / -1" }}>
          Task name
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Lab report, chapter questions, SAT math..."
            required
          />
        </label>

        <p className="mt-4 mb-2 text-sm text-[var(--ink-soft)]">Type</p>
        <div className="pills">
          {TASK_TYPES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`pill ${type === item.value ? "on" : ""}`}
              onClick={() => {
                setType(item.value);
                if (isExamType(item.value)) {
                  setEstimatedMinutes(120);
                  setCanSplit(true);
                  if (priority === "low") setPriority("medium");
                }
                if (item.value === "project") {
                  setEstimatedMinutes(120);
                  stepsTouched.current = false;
                }
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid-form mt-4">
          <label className="field">
            Class
            <input
              value={className}
              onChange={(event) => setClassName(event.target.value)}
              placeholder="Biology"
            />
          </label>
          <label className={`field ${dueInvalid ? "invalid" : ""}`}>
            Due
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              required
              aria-invalid={dueInvalid}
            />
            {dueInvalid && <p className="due-error">{PAST_DUE_INPUT_MESSAGE}</p>}
          </label>
          <label className="field">
            Estimated minutes
            <input
              type="number"
              min={10}
              step={5}
              value={estimatedMinutes}
              onChange={(event) => setEstimatedMinutes(Number(event.target.value))}
              required
            />
          </label>
        </div>

        <p className="mt-4 mb-2 text-sm text-[var(--ink-soft)]">Difficulty</p>
        <div className="pills">
          {DIFFICULTIES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`pill ${difficulty === item.value ? "on" : ""}`}
              onClick={() => setDifficulty(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <p className="mt-4 mb-2 text-sm text-[var(--ink-soft)]">Priority</p>
        <div className="pills">
          {PRIORITIES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={`pill ${priority === item.value ? "on" : ""}`}
              onClick={() => setPriority(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {type === "project" && steps.length > 0 && (
          <div className="mt-5">
            <ProjectStepsEditor
              steps={steps}
              dueAt={toWallDateTime(dueAt)}
              totalMinutes={estimatedMinutes || 120}
              onChange={(next) => {
                stepsTouched.current = true;
                setSteps(next);
              }}
            />
          </div>
        )}

        <label className="mt-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="checkbox"
            checked={canSplit}
            onChange={(event) => setCanSplit(event.target.checked)}
          />
          Split across multiple sittings
        </label>

        <button className={`btn save mt-6 ${busy ? "save-busy" : ""}`} type="submit" disabled={busy || dueInvalid}>
          {phase === "saving" && "Saving..."}
          {phase === "planning" && (
            <span className="save-plan-label">
              Building your plan...
              <span className="plan-dots" aria-hidden>
                <span>{dots >= 1 ? "●" : "○"}</span>
                <span>{dots >= 2 ? "●" : "○"}</span>
                <span>{dots >= 3 ? "●" : "○"}</span>
              </span>
            </span>
          )}
          {phase === "idle" && "Save task"}
        </button>
      </form>

      {afterSave?.kind === "plan" &&
        (() => {
          const live = state.tasks.find((item) => item.id === afterSave.task.id) ?? afterSave.task;
          const plan = planFromStudySessions(live, state.studySessions) ?? afterSave.plan;
          return (
            <StudyPlanModal
              task={live}
              plan={plan}
              onAdd={() => {
                addPlanToSchedule(live.id);
                setAfterSave(null);
              }}
              onClose={() => setAfterSave(null)}
            />
          );
        })()}
      {afterSave?.kind === "noTime" && (
        <NoFreeTimeModal
          task={afterSave.task}
          reason={afterSave.reason}
          onClose={() => setAfterSave(null)}
        />
      )}
      {afterSave?.kind === "fallback" && (
        <PlanFallbackModal task={afterSave.task} onClose={() => setAfterSave(null)} />
      )}
      {duplicate && (
        <DuplicateTaskModal
          existing={duplicate.existing}
          onCancel={() => setDuplicate(null)}
          onView={() => {
            const id = duplicate.existing.id;
            setDuplicate(null);
            router.push(`/homework/${id}`);
          }}
          onAddAnyway={() => {
            const pending = duplicate.pending;
            setDuplicate(null);
            void savePending(pending);
          }}
        />
      )}
    </div>
  );
}
