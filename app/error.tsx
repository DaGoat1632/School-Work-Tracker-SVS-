"use client";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card space-y-3 p-5">
      <p className="font-medium">This screen hit a snag.</p>
      <p className="text-sm text-[var(--ink-soft)]">Your tasks are still saved in this browser.</p>
      <button type="button" className="btn work" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
