"use client";

import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_VOICE_RATE,
  englishVoices,
  pickDefaultVoice,
  resolveVoice,
  speakText,
  unlockAudio,
  waitForVoices,
  VOICE_PREVIEW_LINE,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
} from "@/lib/speech";
import { useStore } from "@/lib/store";

export function VoiceSettings() {
  const { state, updatePreferences } = useStore();
  const prefs = state.preferences;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    function apply(list: SpeechSynthesisVoice[]) {
      if (!cancelled) setVoices(englishVoices(list));
    }
    void waitForVoices().then(apply);
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const onChange = () => apply(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    return () => {
      cancelled = true;
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
    };
  }, []);

  useEffect(() => {
    if (!voices.length || !prefs.voiceURI) return;
    const saved = voices.find((voice) => voice.voiceURI === prefs.voiceURI);
    if (saved && /^(alex|fred|samantha)\b/i.test(saved.name)) {
      const recommended = pickDefaultVoice(voices);
      if (recommended && recommended.voiceURI !== prefs.voiceURI) {
        updatePreferences({ voiceURI: recommended.voiceURI });
      }
    }
  }, [voices, prefs.voiceURI, updatePreferences]);

  const selected = useMemo(() => resolveVoice(voices, prefs.voiceURI), [voices, prefs.voiceURI]);
  const selectValue = selected?.voiceURI ?? "";

  return (
    <section className="card p-5" style={{ gridColumn: "1 / -1" }}>
      <h2 className="text-lg">Voice</h2>
      <p className="mt-1 text-sm text-[var(--ink-soft)]">
        Schedi speaks with Grok’s Leo voice. Mute it here, or it will use a voice on this device if Leo cannot play.
      </p>
      <div className="grid-form mt-4">
        <label className="field" style={{ gridColumn: "1 / -1" }}>
          English voices on this device
          <select
            value={selectValue}
            disabled={voices.length === 0}
            onChange={(event) => updatePreferences({ voiceURI: event.target.value })}
          >
            {voices.length === 0 ? (
              <option value="">No English voices found</option>
            ) : (
              voices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name}
                  {pickDefaultVoice(voices)?.voiceURI === voice.voiceURI ? " (recommended)" : ""}
                  {voice.lang ? ` · ${voice.lang}` : ""}
                </option>
              ))
            )}
          </select>
        </label>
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
        <button
          type="button"
          className="btn work"
          disabled={previewing}
          onClick={() => {
            unlockAudio();
            setPreviewing(true);
            void speakText(VOICE_PREVIEW_LINE, {
              voiceURI: selectValue || prefs.voiceURI,
              rate: prefs.voiceRate || DEFAULT_VOICE_RATE,
              voiceName: selected?.name,
            }).finally(() => setPreviewing(false));
          }}
        >
          {previewing ? "Playing…" : "Preview"}
        </button>
      </div>
    </section>
  );
}
