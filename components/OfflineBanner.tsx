"use client";

import { useEffect, useState } from "react";
import { OFFLINE_BANNER, OFFLINE_LEO_MESSAGE, SAVE_FAIL_MESSAGE } from "@/lib/persist";
import { useStore } from "@/lib/store";

export function OfflineBanner() {
  const { saveError, retrySave } = useStore();
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    function sync() {
      setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
    }
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline && !saveError) return null;

  return (
    <div className="status-banners" role="status">
      {offline ? (
        <p className="offline-banner">
          {OFFLINE_BANNER} {OFFLINE_LEO_MESSAGE}
        </p>
      ) : null}
      {saveError ? (
        <div className="save-fail-banner">
          <p>{saveError || SAVE_FAIL_MESSAGE}</p>
          <button type="button" className="btn work" onClick={() => retrySave()}>
            Try again
          </button>
        </div>
      ) : null}
    </div>
  );
}
