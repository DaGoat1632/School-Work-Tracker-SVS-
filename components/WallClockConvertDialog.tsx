"use client";

import { useStore } from "@/lib/store";

export function WallClockConvertDialog() {
  const { wallChanges, convertWallClock, skipWallConvert } = useStore();
  if (!wallChanges?.length) return null;

  return (
    <div className="hw-remove-overlay">
      <div className="hw-remove-overlay-bg" aria-hidden />
      <div className="hw-remove-modal wall-convert-modal" role="dialog" aria-labelledby="wall-convert-title">
        <p id="wall-convert-title" className="hw-remove-title">
          Keep times as the clock on the wall
        </p>
        <p className="hw-remove-body">
          A due time of 11:59 PM will stay 11:59 PM after a time zone or daylight saving change,
          the same way school hours already work. I’ll back up your saved data first and only
          convert once.
        </p>
        <p className="hw-remove-body">Here’s what will stay on the same clock:</p>
        <ul className="wall-convert-list">
          {wallChanges.map((change) => (
            <li key={change.id}>
              <strong>{change.label}</strong>
              <span>
                {change.from} → keep {change.to}
              </span>
            </li>
          ))}
        </ul>
        <div className="hw-remove-actions">
          <button type="button" className="btn work" onClick={() => convertWallClock()}>
            Convert
          </button>
          <button type="button" className="btn ghost" onClick={() => skipWallConvert()}>
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
