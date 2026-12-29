"use client";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="p-6">
        <p className="text-lg font-medium">Schedi hit a snag loading this page.</p>
        <p className="mt-2 text-sm text-neutral-600">Your tasks are still saved in this browser.</p>
        <button
          type="button"
          className="mt-4 rounded-lg bg-orange-500 px-4 py-2 text-white"
          onClick={() => reset()}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
