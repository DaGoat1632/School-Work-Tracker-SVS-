"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_VOICE_NAME,
  DEFAULT_VOICE_RATE,
  speakText,
  unlockAudio,
  VOICE_PREVIEW_LINE,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
} from "@/lib/speech";
import { useStore } from "@/lib/store";

export function VoiceSettings() {
  const { state, updatePreferences } = useStore();
  const prefs = state.preferences;
  const [previewing, setPreviewing] = useState(false);
  const [openaiReady, setOpenaiReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/speak")
      .then((response) => response.json() as Promise<{ openai?: boolean }>)
      .then((payload) => {
        if (!cancelled) setOpenaiReady(Boolean(payload.openai));
      })
      .catch(() => {
        if (!cancelled) setOpenaiReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="card p-5" style={{ gridColumn: "1 / -1" }}>
      <h2 className="text-lg">Voice</h2>
      <p className="mt-1 text-sm text-[var(--ink-soft)]">
        Spoken replies use OpenAI Text-to-Speech with <strong>Onyx</strong> — a warm male voice. The API
        key stays on the server.
      </p>
      {openaiReady === false ? (
        <p className="voice-heard mt-2">
          OpenAI isn&apos;t connected on this site. Add <code>OPENAI_API_KEY</code> in{" "}
          <code>.env.local</code> and in Vercel → Settings → Environment Variables, then Redeploy. Don&apos;t
          paste the key in chat.
        </p>
      ) : null}
      <div className="voice-picks mt-4">
        <div className="voice-pick on">
          <div className="voice-pick-main">
            <span className="voice-pick-name">{DEFAULT_VOICE_NAME}</span>
            <span className="voice-pick-desc">Warm male voice</span>
          </div>
          <button
            type="button"
            className="btn work"
            disabled={previewing}
            onClick={() => {
              unlockAudio();
              setPreviewing(true);
              void speakText(VOICE_PREVIEW_LINE, {
                rate: prefs.voiceRate || DEFAULT_VOICE_RATE,
              }).finally(() => setPreviewing(false));
            }}
          >
            {previewing ? "Playing…" : "Preview"}
          </button>
        </div>
      </div>
      <div className="grid-form mt-4">
        <label className="field" style={{ gridColumn: "1 / -1" }}>
          Speed {prefs.voiceRate.toFixed(2)}
          <input
            type="range"
            min={VOICE_RATE_MIN}
            max={VOICE_RATE_MAX}
            step={0.05}
            value={prefs.voiceRate}
            onChange={(event) => updatePreferences({ voiceRate: Number(event.target.value) })}
          />
        </label>
        <label className="voice-switch">
          <input
            type="checkbox"
            checked={prefs.voiceMuted}
            onChange={(event) => updatePreferences({ voiceMuted: event.target.checked })}
          />
          Mute voice
        </label>
      </div>
    </section>
  );
}
