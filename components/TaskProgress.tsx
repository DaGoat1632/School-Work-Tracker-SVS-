import { formatDuration } from "@/lib/format";

export function TaskProgress({
  doneLabel,
  remainingMinutes,
  percent,
}: {
  doneLabel: string;
  remainingMinutes: number;
  percent: number;
}) {
  return (
    <>
      <div className="project-progress-meta">
        <span>{doneLabel}</span>
        <span>{formatDuration(remainingMinutes)} left</span>
      </div>
      <div
        className="project-progress-track"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
    </>
  );
}
