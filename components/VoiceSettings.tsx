"use client";

import { useState } from "react";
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

  return (
    <section className="card p-5" style={{ gridColumn: "1 / -1" }}>
      <h2 className="text-lg">Voice</h2>
      <p className="mt-1 text-sm text-[var(--ink-soft)]">
        Schedi speaks with Grok. Preview a voice, then tap it to save. If Grok cannot play, it uses a voice on this
        device.
      </p>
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
                  {voice.id === "rex" ? " (default)" : ""}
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
                  void speakText(VOICE_PREVIEW_LINE, {
                    rate: prefs.voiceRate || DEFAULT_VOICE_RATE,
                    grokVoice: voice.id,
                  }).finally(() => setPreviewing(null));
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
