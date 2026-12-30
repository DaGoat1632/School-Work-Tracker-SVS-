"use client";

import Link from "next/link";
import { END_AFTER_START_MESSAGE, invertedEvents } from "@/lib/eventTimes";
import { useStore } from "@/lib/store";

export function InvertedTimesBanner() {
  const { state } = useStore();
  const bad = invertedEvents(state.events);
  if (bad.length === 0) return null;

  return (
    <section className="space-y-2">
      {bad.map((event) => (
        <div key={event.id} className="overflow-fix">
          <p>
            ⚠ {event.title}: {END_AFTER_START_MESSAGE}. Please correct it.
          </p>
          <div className="overflow-actions">
            <Link href={`/activities?fix=${encodeURIComponent(event.id)}`} className="overflow-btn">
              Fix times
            </Link>
          </div>
        </div>
      ))}
    </section>
  );
}
