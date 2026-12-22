"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_VOICE_RATE,
  speakText,
  unlockAudio,
  VOICE_PREVIEW_LINE,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
} from "@/lib/speech";
import { GROK_VOICES, allowGrokVoice } from "@/lib/grokVoice";
import { useStore } from "@/lib/store";

export function VoiceSettings() {
  const { state, updatePreferences } = useStore();
  const prefs = state.preferences;
  const selected = allowGrokVoice(prefs.grokVoice);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [grokReady, setGrokReady] = useState<boolean | null>(null);
  const [previewSource, setPreviewSource] = useState<"grok" | "device" | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/speak")
      .then((response) => response.json() as Promise<{ grok?: boolean }>)
      .then((payload) => {
        if (!cancelled) setGrokReady(Boolean(payload.grok));
      })
      .catch(() => {
        if (!cancelled) setGrokReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="card p-5" style={{ gridColumn: "1 / -1" }}>
      <h2 className="text-lg">Voice</h2>
      <p className="mt-1 text-sm text-[var(--ink-soft)]">
        Ara is the warm, friendly Grok voice. Preview one, then tap the name to save it for every spoken
        reply.
      </p>
      {grokReady === false ? (
        <p className="voice-heard mt-2">
          Grok isn&apos;t connected on this site, so you&apos;ll hear a voice on this device. Add{" "}
          <code>XAI_API_KEY</code> in Vercel → Settings → Environment Variables, then Redeploy. Don&apos;t
          paste the key in chat.
        </p>
      ) : null}
      {previewSource === "device" ? (
        <p className="voice-heard mt-2">That preview used a voice on this device, not Grok.</p>
      ) : null}
      <div className="voice-picks mt-4">
        {GROK_VOICES.map((voice) => {
          const on = selected === voice.id;
          return (
            <div key={voice.id} className={`voice-pick ${on ? "on" : ""}`}>
              <button
                type="button"
                className="voice-pick-main"
                onClick={() => updatePreferences({ grokVoice: voice.id })}
              >
                <span className="voice-pick-name">
                  {voice.name}
                  {voice.id === "ara" ? " (default)" : ""}
                </span>
                <span className="voice-pick-desc">{voice.description}</span>
              </button>
              <button
                type="button"
                className="btn work"
                disabled={previewing != null}
                onClick={() => {
                  unlockAudio();
                  setPreviewing(voice.id);
                  setPreviewSource(null);
                  void speakText(VOICE_PREVIEW_LINE, {
                    rate: prefs.voiceRate || DEFAULT_VOICE_RATE,
                    grokVoice: voice.id,
                  })
                    .then((result) => {
                      setPreviewSource(result.source === "grok" ? "grok" : "device");
                    })
                    .finally(() => setPreviewing(null));
                }}
              >
                {previewing === voice.id ? "Playing…" : "Preview"}
              </button>
            </div>
          );
        })}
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
