"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { CancelActivityDialog } from "@/components/CancelActivityDialog";
import { ScheduleDayDetail } from "@/components/ScheduleDayDetail";
import { useScheduleDetail } from "@/components/scheduleDetailContext";
import { findScheduleRow, scheduleItemFields } from "@/lib/scheduleDetail";
import { useStore } from "@/lib/store";
import { parseISODate } from "@/lib/time";

export function ScheduleDetailHost() {
  const { state, clickSessionDone, removeTask } = useStore();
  const { target, close, openDay } = useScheduleDetail();
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    setCancelId(null);
    setConfirmRemove(false);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const previous = document.activeElement;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [target, close]);

  if (!target) return null;

  const day = parseISODate(target.dateKey);
  if (!day) return null;

  if (target.kind === "day") {
    const heading = day.toLocaleDateString([], {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    return (
      <div className="hw-remove-overlay schedule-detail-overlay">
        <button type="button" className="hw-remove-overlay-bg" aria-label="Close" onClick={close} />
        <div
          className="hw-remove-modal schedule-detail"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className="schedule-detail-top">
            <p id={titleId} className="hw-remove-title">
              {heading}
            </p>
            <button ref={closeRef} type="button" className="btn ghost" onClick={close}>
              Close
            </button>
          </div>
          <ScheduleDayDetail day={day} now={new Date()} surface="month" />
        </div>
      </div>
    );
  }

  const row = findScheduleRow(state, target.dateKey, target.rowId);
  if (!row) {
    return (
      <div className="hw-remove-overlay schedule-detail-overlay">
        <button type="button" className="hw-remove-overlay-bg" aria-label="Close" onClick={close} />
        <div className="hw-remove-modal schedule-detail" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <p id={titleId} className="hw-remove-title">
            That block is gone
          </p>
          <button ref={closeRef} type="button" className="btn ghost" onClick={close}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const fields = scheduleItemFields(state, target.dateKey, row);
  const done = Boolean(row.completed);

  return (
    <div className="hw-remove-overlay schedule-detail-overlay">
      <button type="button" className="hw-remove-overlay-bg" aria-label="Close" onClick={close} />
      <div
        className="hw-remove-modal schedule-detail"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="schedule-detail-top">
          <p id={titleId} className="hw-remove-title">
            {fields.name}
          </p>
          <button ref={closeRef} type="button" className="btn ghost" onClick={close}>
            Close
          </button>
        </div>
        <dl className="schedule-detail-fields">
          <div>
            <dt>Date</dt>
            <dd>{fields.date}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{fields.time}</dd>
          </div>
          {fields.due ? (
            <div>
              <dt>Due date</dt>
              <dd>{fields.due}</dd>
            </div>
          ) : null}
        </dl>
        <div className="schedule-detail-actions">
          {fields.editHref ? (
            <Link href={fields.editHref} className="btn secondary" onClick={close}>
              Edit
            </Link>
          ) : null}
          {row.kind === "study" && row.sessionId ? (
            <button
              type="button"
              className="btn work"
              onClick={() => {
                clickSessionDone(row.sessionId!);
                close();
              }}
            >
              {done ? "Undo" : "Done"}
            </button>
          ) : null}
          {fields.canRemove ? (
            row.activityId ? (
              <button type="button" className="btn ghost" onClick={() => setCancelId(row.activityId!)}>
                Remove
              </button>
            ) : (
              <button type="button" className="btn ghost" onClick={() => setConfirmRemove(true)}>
                Remove
              </button>
            )
          ) : null}
        </div>
        {confirmRemove && row.taskId ? (
          <div className="schedule-detail-confirm">
            <p>Remove {fields.name}?</p>
            <div className="schedule-detail-actions">
              <button type="button" className="btn secondary" onClick={() => setConfirmRemove(false)}>
                Keep it
              </button>
              <button
                type="button"
                className="btn work"
                onClick={() => {
                  removeTask(row.taskId!);
                  close();
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ) : null}
        <button type="button" className="btn ghost schedule-detail-back" onClick={() => openDay(target.dateKey)}>
          Day list
        </button>
      </div>
      {cancelId ? (
        <CancelActivityDialog
          eventId={cancelId}
          dateKey={target.dateKey}
          onClose={() => {
            setCancelId(null);
            close();
          }}
        />
      ) : null}
    </div>
  );
}
