"use client";

import { isRepeatingEvent } from "@/lib/eventDays";
import { useStore } from "@/lib/store";
import { formatWeekdayLong, parseISODate, weekday } from "@/lib/time";

export function CancelActivityDialog({
  eventId,
  dateKey,
  onClose,
}: {
  eventId: string;
  dateKey: string;
  onClose: () => void;
}) {
  const { state, cancelEventDay, removeEvent } = useStore();
  const event = state.events.find((item) => item.id === eventId);
  if (!event) return null;
  const repeating = isRepeatingEvent(event);
  const day = parseISODate(dateKey);
  const dayName = day ? formatWeekdayLong(weekday(day)) : dateKey;

  return (
    <div className="hw-remove-overlay">
      <button type="button" className="hw-remove-overlay-bg" aria-label="Close" onClick={onClose} />
      <div className="hw-remove-modal" role="dialog" aria-labelledby="cancel-activity-title">
        <p id="cancel-activity-title" className="hw-remove-title">
          Cancel {event.title}?
        </p>
        <p className="hw-remove-body">
          {repeating
            ? `Only this day keeps ${event.title} on other ${dayName}s. Every week removes it from the whole week.`
            : `This removes ${event.title} from ${dayName}.`}
        </p>
        <p className="hw-remove-pill">{event.title}</p>
        <div className={`hw-remove-actions ${repeating ? "three" : ""}`}>
          <button type="button" className="hw-keep" onClick={onClose}>
            Keep it
          </button>
          {repeating ? (
            <>
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  cancelEventDay(event.id, dateKey);
                  onClose();
                }}
              >
                Only this day
              </button>
              <button
                type="button"
                className="hw-yes-remove"
                onClick={() => {
                  removeEvent(event.id);
                  onClose();
                }}
              >
                Every week
              </button>
            </>
          ) : (
            <button
              type="button"
              className="hw-yes-remove"
              onClick={() => {
                removeEvent(event.id);
                onClose();
              }}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
