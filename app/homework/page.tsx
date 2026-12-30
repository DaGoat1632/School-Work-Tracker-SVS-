"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { HydrateGate } from "@/components/HydrateGate";
import { HomeworkSessionList } from "@/components/HomeworkSessionList";
import { MoveDuePanel } from "@/components/MoveDuePanel";
import { ProjectStepsEditor } from "@/components/ProjectStepsEditor";
import { ProjectStepsPanel } from "@/components/ProjectStepsPanel";
import { StudyPlanModal } from "@/components/StudyPlanModal";
import { TypeIcon } from "@/components/TypeIcon";
import {
  canSaveDueAt,
  hoursNeededLabel,
  isDueDateTimePast,
  isPastDue,
  PAST_DUE_INPUT_MESSAGE,
  pastDueDateLabel,
} from "@/lib/due";
import { isPlanStale } from "@/lib/planVersion";
import { completedMinutes, remainingMinutes } from "@/lib/studySessions";
import { homeworkBadge } from "@/lib/overview";
import { OverflowFix } from "@/components/OverflowFix";
import { explainUnscheduled, visibleStudySessions } from "@/lib/plannedWork";
import {
  alignStepMinutes,
  clampStepsBeforeDue,
  isProjectTask,
  stepProgress,
} from "@/lib/projectSteps";
import { planFromStudySessions } from "@/lib/aiStudyPlan";
import { planHoursForTask } from "@/lib/requestStudyPlan";
import { useStore } from "@/lib/store";
import { formatDue } from "@/lib/time";
import type { Difficulty, ProjectStep, StudySession, Task, TaskPriority } from "@/lib/types";
import { glyphIcon, homeworkTypeGlyph } from "@/lib/typeIcons";

const HOUR_OPTIONS = [
  { label: "0.5h", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
  { label: "3h", minutes: 180 },
  { label: "4h", minutes: 240 },
  { label: "5h", minutes: 300 },
  { label: "6h+", minutes: 360 },
];

function hoursNeeded(task: Task, sessions: StudySession[]): string {
  return hoursNeededLabel(
    remainingMinutes(task, sessions),
    task.estimatedMinutes,
    completedMinutes(task.id, sessions),
  );
}

function selectedHourMinutes(minutes: number): number {
  if (minutes >= 360) return 360;
  return HOUR_OPTIONS.reduce((best, option) =>
    Math.abs(option.minutes - minutes) < Math.abs(best.minutes - minutes) ? option : best,
  ).minutes;
}

function toDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function IconEdit() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" aria-hidden>
      <path
        d="M7 7H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20.385 6.585a2.1 2.1 0 0 0-2.97-2.97L8.999 12v3h3l8.386-8.415Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="m16 5 3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" aria-hidden>
      <path d="M4 7h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M10 11v6M14 11v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TaskEditForm({
  task,
  focusField,
  onCancel,
  onSave,
}: {
  task: Task;
  focusField?: string | null;
  onCancel: () => void;
  onSave: (patch: Partial<Task>, base: Task) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [className, setClassName] = useState(task.className);
  const [dueAt, setDueAt] = useState(toDateTimeLocal(task.dueAt));
  const [minutes, setMinutes] = useState(selectedHourMinutes(task.estimatedMinutes));
  const [hoursTouched, setHoursTouched] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>(task.difficulty);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [steps, setSteps] = useState<ProjectStep[]>(task.steps ?? []);
  const baseTask = useRef(task);
  const editingSteps = isProjectTask(task) || steps.length > 0;

  const dueUnchanged = toDateTimeLocal(task.dueAt) === dueAt;
  const dueInvalid = Boolean(dueAt) && isDueDateTimePast(dueAt) && !dueUnchanged;
  const dueIso = dueAt ? new Date(dueAt).toISOString() : task.dueAt;
  const stepMinutes = steps.reduce((sum, step) => sum + (step.estimatedMinutes || 0), 0);

  useEffect(() => {
    if (!editingSteps || !dueAt || !Number.isFinite(new Date(dueIso).getTime())) return;
    setSteps((current) =>
      clampStepsBeforeDue(
        hoursTouched ? alignStepMinutes(current, minutes) : current,
        dueIso,
      ),
    );
  }, [dueAt, dueIso, editingSteps, hoursTouched, minutes]);

  function save() {
    if (!title.trim() || !dueAt) return;
    if (!canSaveDueAt(dueAt, new Date(), task.dueAt)) return;
    const nextSteps = editingSteps ? clampStepsBeforeDue(steps, dueIso) : undefined;
    onSave({
      title: title.trim(),
      className: className.trim(),
      dueAt: dueIso,
      ...(hoursTouched || nextSteps
        ? {
            estimatedMinutes: nextSteps?.length ? stepMinutes : minutes,
            remainingMinutes: nextSteps?.length ? stepProgress(nextSteps).remainingMinutes : minutes,
          }
        : {}),
      difficulty,
      priority,
      ...(nextSteps && (nextSteps.length > 0 || (task.steps?.length ?? 0) > 0)
        ? { steps: nextSteps }
        : {}),
    }, baseTask.current);
  }

  return (
    <form
      className="hw-edit-form"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label className="hw-field">
        <span>Task name</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="hw-field">
        <span>Subject</span>
        <input value={className} onChange={(event) => setClassName(event.target.value)} />
      </label>
      <label className={`hw-field ${dueInvalid ? "invalid" : ""}`}>
        <span>Due</span>
        <input
          id="hw-due"
          type="datetime-local"
          value={dueAt}
          onChange={(event) => setDueAt(event.target.value)}
          aria-invalid={dueInvalid}
          autoFocus={focusField === "due"}
        />
        {dueInvalid && <p className="due-error">{PAST_DUE_INPUT_MESSAGE}</p>}
      </label>
      <div className="hw-field">
        <span>Difficulty</span>
        <div className="hw-hours">
          {(["easy", "medium", "hard"] as Difficulty[]).map((item) => (
            <button
              key={item}
              type="button"
              className={`hw-hour ${difficulty === item ? "on" : ""}`}
              onClick={() => setDifficulty(item)}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="hw-field">
        <span>Priority</span>
        <div className="hw-hours">
          {(["low", "medium", "high"] as TaskPriority[]).map((item) => (
            <button
              key={item}
              type="button"
              className={`hw-hour ${priority === item ? "on" : ""}`}
              onClick={() => setPriority(item)}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="hw-field" id="hw-minutes">
        <span>Hours needed</span>
        <div className="hw-hours">
          {HOUR_OPTIONS.map((option) => (
            <button
              key={option.label}
              type="button"
              className={`hw-hour ${minutes === option.minutes ? "on" : ""}`}
              autoFocus={focusField === "minutes" && minutes === option.minutes}
              onClick={() => {
                setHoursTouched(true);
                setMinutes(option.minutes);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {editingSteps && (
        <ProjectStepsEditor
          steps={steps}
          dueAt={dueIso}
          totalMinutes={hoursTouched ? minutes : stepMinutes || task.estimatedMinutes}
          onChange={(next) => {
            setSteps(next);
            const sum = next.reduce((acc, step) => acc + (step.estimatedMinutes || 0), 0);
            if (sum !== minutes) {
              setHoursTouched(true);
              setMinutes(sum);
            }
          }}
        />
      )}
      <div className="hw-edit-actions">
        <button type="button" className="hw-cancel" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="hw-save" disabled={dueInvalid}>
          Save changes
        </button>
      </div>
    </form>
  );
}

function TaskCard({
  task,
  now,
  busy,
  editing,
  editField,
  leaving,
  movingDue,
  onToggle,
  onPlan,
  onViewPlan,
  onEdit,
  onCancelEdit,
  onSave,
  onAskRemove,
  onMoveDue,
  onCancelMove,
  onPickDue,
  onTurnedIn,
}: {
  task: Task;
  now: Date;
  busy: boolean;
  editing: boolean;
  editField?: string | null;
  leaving: boolean;
  movingDue: boolean;
  onToggle: () => void;
  onPlan: () => void;
  onViewPlan: () => void;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSave: (patch: Partial<Task>, base: Task) => void;
  onAskRemove: () => void;
  onMoveDue: () => void;
  onCancelMove: () => void;
  onPickDue: (iso: string) => void;
  onTurnedIn: () => void;
}) {
  const { state, toggleProjectStep } = useStore();
  const badge = task.completed ? "OK" : homeworkBadge(task, state, now);
  const pastDue = !task.completed && isPastDue(task.dueAt, now);
  const warn =
    !task.completed && !pastDue ? explainUnscheduled(task, state, now) : null;
  const planned = visibleStudySessions(state.studySessions, task.id);
  const hasPlan =
    Boolean(task.aiPlan?.plan?.length) ||
    state.studySessions.some((session) => session.taskId === task.id && !session.skipped);
  const stale = isPlanStale(task.aiPlan);
  const urgent = badge === "Urgent" && !task.completed && !pastDue;

  return (
    <article
      className={`task-row ${urgent ? "urgent" : ""} ${task.completed ? "done" : ""} ${leaving ? "hw-leaving" : ""}`}
    >
      <div className="task-row-main">
        <input
          type="checkbox"
          className="round-check"
          checked={task.completed}
          onChange={onToggle}
          aria-label={`Mark ${task.title} done`}
        />
        <TypeIcon
          kind={homeworkTypeGlyph(task).kind}
          icon={glyphIcon(homeworkTypeGlyph(task).glyph)}
        />
        <div className="min-w-0 flex-1">
          <p className="task-name">
            <Link href={`/homework/${task.id}`}>{task.title}</Link>
          </p>
          <p className="task-meta">
            {task.className || "General"} · Due {formatDue(task.dueAt)} · {hoursNeeded(task, state.studySessions)}
          </p>
          {warn && <OverflowFix task={task} message={warn} compact />}
          {pastDue && <p className="past-due-tag">Past due since {pastDueDateLabel(task.dueAt)}</p>}
          {stale && !pastDue && <p className="task-warn">This plan is out of date</p>}
          {!editing &&
            (task.steps && task.steps.length > 0 ? (
              <ProjectStepsPanel
                steps={task.steps}
                now={now}
                taskId={task.id}
                sessions={state.studySessions}
                onToggle={(stepId) => toggleProjectStep(task.id, stepId)}
              />
            ) : (
              <HomeworkSessionList task={task} sessions={planned} now={now} />
            ))}
        </div>
        <div className="hw-actions">
          {!task.completed && pastDue && (
            <>
              <button type="button" className="hw-plan-btn view" onClick={onMoveDue}>
                Move due date
              </button>
              <button type="button" className="hw-plan-btn" onClick={onTurnedIn}>
                I turned it in
              </button>
              <button type="button" className="hw-edit-btn" onClick={onEdit}>
                <IconEdit />
                Edit
              </button>
            </>
          )}
          {!task.completed && !pastDue && (
            <>
              {stale && (
                <button
                  type="button"
                  className={`hw-plan-btn ${busy ? "planning" : ""}`}
                  disabled={busy}
                  onClick={onPlan}
                >
                  {busy ? "Planning..." : "Regenerate"}
                </button>
              )}
              {hasPlan ? (
                <button type="button" className="hw-plan-btn view" onClick={onViewPlan}>
                  View plan
                </button>
              ) : (
                <button
                  type="button"
                  className={`hw-plan-btn ${busy ? "planning" : ""}`}
                  disabled={busy}
                  onClick={onPlan}
                >
                  {busy ? "Planning..." : "Plan it"}
                </button>
              )}
              <button type="button" className="hw-edit-btn" onClick={onEdit}>
                <IconEdit />
                Edit
              </button>
            </>
          )}
          <button type="button" className="hw-remove-btn" onClick={onAskRemove}>
            <IconTrash />
            Remove
          </button>
        </div>
      </div>
      {editing && !task.completed && (
        <TaskEditForm task={task} focusField={editField} onCancel={onCancelEdit} onSave={onSave} />
      )}
      {movingDue && pastDue && (
        <MoveDuePanel now={now} onCancel={onCancelMove} onSave={onPickDue} />
      )}
    </article>
  );
}

export default function HomeworkPage() {
  return (
    <HydrateGate>
      <HomeworkPageBody />
    </HydrateGate>
  );
}

function HomeworkPageBody() {
  const {
    state,
    updateTask,
    removeTask,
    saveAiPlan,
    addPlanToSchedule,
    requestCompleteConfirm,
    confirmTaskComplete,
  } = useStore();
  const now = new Date();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editField, setEditField] = useState<string | null>(null);
  const [removeTaskItem, setRemoveTaskItem] = useState<Task | null>(null);
  const [turnedInItem, setTurnedInItem] = useState<Task | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [movingDueId, setMovingDueId] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const edit = params.get("edit");
    if (edit) {
      setEditingId(edit);
      setEditField(params.get("field"));
    }
  }, []);

  const openTasks = [...state.tasks].filter((task) => !task.completed);
  const pastDue = openTasks.filter((task) => isPastDue(task.dueAt, now));
  const open = openTasks
    .filter((task) => !isPastDue(task.dueAt, now))
    .sort((a, b) => {
      const order = { Urgent: 0, Soon: 1, OK: 2 };
      return order[homeworkBadge(a, state, now)] - order[homeworkBadge(b, state, now)];
    });
  const done = state.tasks.filter((task) => task.completed);
  const atRisk = open.filter((task) => homeworkBadge(task, state, now) === "Urgent").length;
  const liveOpen = openTask
    ? (state.tasks.find((item) => item.id === openTask.id) ?? openTask)
    : null;
  const openPlan = liveOpen ? planFromStudySessions(liveOpen, state.studySessions) : null;

  async function planIt(task: Task) {
    setBusyId(task.id);
    setMessage("");
    try {
      const result = await planHoursForTask({
        task,
        events: state.events,
        studySessions: state.studySessions,
        tasks: state.tasks,
        preferences: state.preferences,
        extraStudyMinutesByDate: state.extraStudyMinutesByDate,
      });
      if (result.blocked === "pastDue") return;
      if (result.noWindows || !result.plan) {
        setMessage(result.reason?.message ?? "No free time found before this deadline.");
        return;
      }
      saveAiPlan(task.id, result.plan);
      setOpenTask({ ...task, aiPlan: result.plan, planAddedToSchedule: true, id: task.id });
    } catch {
      return;
    } finally {
      setBusyId(null);
    }
  }

  function confirmRemove() {
    if (!removeTaskItem) return;
    const id = removeTaskItem.id;
    setRemoveTaskItem(null);
    setLeavingId(id);
    window.setTimeout(() => {
      removeTask(id);
      setLeavingId((current) => (current === id ? null : current));
    }, 280);
  }

  function renderCard(task: Task) {
    return (
      <TaskCard
        key={task.id}
        task={task}
        now={now}
        busy={busyId === task.id}
        editing={editingId === task.id}
        editField={editingId === task.id ? editField : null}
        leaving={leavingId === task.id}
        movingDue={movingDueId === task.id}
        onToggle={() => {
          if (task.completed) {
            updateTask(task.id, {
              completed: false,
              remainingMinutes: remainingMinutes(task, state.studySessions),
            });
            return;
          }
          requestCompleteConfirm(task.id);
        }}
        onPlan={() => planIt(task)}
        onViewPlan={() => setOpenTask(task)}
        onEdit={() => {
          setEditingId(task.id);
          setEditField(null);
        }}
        onCancelEdit={() => {
          setEditingId(null);
          setEditField(null);
        }}
        onSave={(patch, base) => {
          const needsPlan =
            Boolean(patch.dueAt && patch.dueAt !== task.dueAt) ||
            Boolean(
              patch.estimatedMinutes != null && patch.estimatedMinutes !== task.estimatedMinutes,
            );
          if (!updateTask(task.id, patch, base)) return;
          setEditingId(null);
          setEditField(null);
          if (needsPlan && !task.steps?.length && !patch.steps?.length) {
            void planIt({ ...task, ...patch });
          }
        }}
        onAskRemove={() => setRemoveTaskItem(task)}
        onMoveDue={() => {
          setMovingDueId((current) => (current === task.id ? null : task.id));
        }}
        onCancelMove={() => setMovingDueId(null)}
        onPickDue={(iso) => {
          updateTask(task.id, { dueAt: iso });
          setMovingDueId(null);
          if (!task.steps?.length) void planIt({ ...task, dueAt: iso });
        }}
        onTurnedIn={() => setTurnedInItem(task)}
      />
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--ink-soft)]">
        {state.tasks.length} {state.tasks.length === 1 ? "task" : "tasks"}
        {pastDue.length > 0 && (
          <span className="badge-count past-due ml-2">
            {pastDue.length} past due
          </span>
        )}
        {atRisk > 0 && <span className="badge-count ml-2">{atRisk} at risk</span>}
      </p>
      {message && <div className="home-warn">{message}</div>}

      {state.tasks.length === 0 && (
        <div className="card p-5 text-sm text-[var(--ink-soft)]">No work yet.</div>
      )}

      {pastDue.length > 0 && (
        <section className="hw-done-section">
          <p className="hw-done-label">Past due</p>
          {pastDue.map(renderCard)}
        </section>
      )}

      {open.map(renderCard)}

      {done.length > 0 && (
        <section className="hw-done-section">
          <p className="hw-done-label">Completed</p>
          {done.map(renderCard)}
        </section>
      )}

      {liveOpen && openPlan?.plan.length ? (
        <StudyPlanModal
          task={liveOpen}
          plan={openPlan}
          stale={isPlanStale(liveOpen.aiPlan)}
          regenerating={busyId === liveOpen.id}
          onRegenerate={() => void planIt(liveOpen)}
          onAdd={
            liveOpen.planAddedToSchedule
              ? undefined
              : () => {
                  addPlanToSchedule(liveOpen.id);
                  setOpenTask(null);
                }
          }
          onClose={() => setOpenTask(null)}
        />
      ) : null}

      {turnedInItem && (
        <div className="hw-remove-overlay">
          <button
            type="button"
            className="hw-remove-overlay-bg"
            aria-label="Close"
            onClick={() => setTurnedInItem(null)}
          />
          <div className="hw-remove-modal" role="dialog" aria-labelledby="hw-turned-in-title">
            <p id="hw-turned-in-title" className="hw-remove-title">
              Mark {turnedInItem.title} as done?
            </p>
            <div className="hw-remove-actions">
              <button type="button" className="hw-keep" onClick={() => setTurnedInItem(null)}>
                Go back
              </button>
              <button
                type="button"
                className="hw-yes-remove"
                onClick={() => {
                  confirmTaskComplete(turnedInItem.id);
                  setTurnedInItem(null);
                }}
              >
                Yes, mark done
              </button>
            </div>
          </div>
        </div>
      )}

      {removeTaskItem && (
        <div className="hw-remove-overlay">
          <button
            type="button"
            className="hw-remove-overlay-bg"
            aria-label="Close"
            onClick={() => setRemoveTaskItem(null)}
          />
          <div className="hw-remove-modal" role="dialog" aria-labelledby="hw-remove-title">
            <p id="hw-remove-title" className="hw-remove-title">
              Remove this task?
            </p>
            <p className="hw-remove-body">
              This deletes the task and its study plan. You can undo for a few seconds after.
            </p>
            <p className="hw-remove-pill">{removeTaskItem.title}</p>
            <div className="hw-remove-actions">
              <button type="button" className="hw-keep" onClick={() => setRemoveTaskItem(null)}>
                Keep it
              </button>
              <button type="button" className="hw-yes-remove" onClick={confirmRemove}>
                Yes, remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
