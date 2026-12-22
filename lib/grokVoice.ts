export const GROK_VOICE_IDS = ["ara", "eve", "rex", "sal", "leo"] as const;

export type GrokVoiceId = (typeof GROK_VOICE_IDS)[number];

export const DEFAULT_GROK_VOICE: GrokVoiceId = "ara";

export const GROK_VOICES: { id: GrokVoiceId; name: string; description: string }[] = [
  { id: "ara", name: "Ara", description: "Warm and friendly" },
  { id: "eve", name: "Eve", description: "Energetic, upbeat British accent" },
  { id: "rex", name: "Rex", description: "Confident and clear" },
  { id: "sal", name: "Sal", description: "Smooth and balanced" },
  { id: "leo", name: "Leo", description: "Authoritative, strong British accent" },
];

export function allowGrokVoice(value: unknown): GrokVoiceId {
  const id = String(value ?? "")
    .trim()
    .toLowerCase();
  return GROK_VOICE_IDS.includes(id as GrokVoiceId) ? (id as GrokVoiceId) : DEFAULT_GROK_VOICE;
}

export function grokVoiceLabel(id: string): string {
  const hit = GROK_VOICES.find((voice) => voice.id === allowGrokVoice(id));
  return hit?.name ?? "Rex";
}
