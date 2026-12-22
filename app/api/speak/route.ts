import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const OPENAI_TTS_URL = "https://api.openai.com/v1/audio/speech";
const OPENAI_VOICE = "onyx";
const OPENAI_INSTRUCTIONS =
  "Speak as a warm, friendly man. Natural, conversational, and encouraging. Not robotic or stiff.";

function spokenText(value: unknown): string {
  return String(value ?? "")
    .replace(/[^\w\s.,?!:;'"\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

function spokenSpeed(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(4, Math.max(0.25, n));
}

async function openaiSpeech(text: string, speed: number, key: string): Promise<Response | null> {
  const headers = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  const attempts = [
    {
      model: "gpt-4o-mini-tts",
      voice: OPENAI_VOICE,
      input: text,
      instructions: `${OPENAI_INSTRUCTIONS} Speak at ${speed} times normal speed.`,
      response_format: "pcm",
    },
    {
      model: "tts-1",
      voice: OPENAI_VOICE,
      input: text,
      response_format: "pcm",
      speed,
    },
  ];
  for (const body of attempts) {
    try {
      const response = await fetch(OPENAI_TTS_URL, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      if (response.ok && response.body) return response;
    } catch {
      // Try the next documented model.
    }
  }
  return null;
}

export async function GET() {
  return NextResponse.json({ openai: Boolean(process.env.OPENAI_API_KEY) });
}

export async function POST(request: Request) {
  let payload: { text?: string; rate?: number };
  try {
    payload = (await request.json()) as { text?: string; rate?: number };
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const text = spokenText(payload.text);
  if (!text) return NextResponse.json({ error: "empty" }, { status: 400 });

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "missing_key" }, { status: 501 });
  }

  const upstream = await openaiSpeech(text, spokenSpeed(payload.rate), key);
  if (!upstream?.body) {
    return NextResponse.json({ error: "tts_failed" }, { status: 502 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "audio/pcm",
      "Cache-Control": "no-store",
      "X-Schedi-Voice": OPENAI_VOICE,
      "X-Schedi-Sample-Rate": "24000",
    },
  });
}
