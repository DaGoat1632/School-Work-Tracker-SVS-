import { NextResponse } from "next/server";
import { allowGrokVoice } from "@/lib/grokVoice";

export const runtime = "nodejs";

const XAI_TTS_URLS = ["https://api.grok.com/v1/tts", "https://api.x.ai/v1/tts"];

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
  return Math.min(1.5, Math.max(0.7, n));
}

async function grokSpeech(text: string, voiceId: string, speed: number, key: string): Promise<Response | null> {
  const body = JSON.stringify({
    text,
    voice_id: voiceId,
    language: "en",
    speed,
    output_format: {
      codec: "mp3",
      sample_rate: 24000,
      bit_rate: 128000,
    },
    text_normalization: true,
  });
  for (const url of XAI_TTS_URLS) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body,
      });
      if (response.ok) return response;
    } catch {
      // Try the next documented host.
    }
  }
  return null;
}

export async function GET() {
  return NextResponse.json({ grok: Boolean(process.env.XAI_API_KEY) });
}

export async function POST(request: Request) {
  let payload: { text?: string; rate?: number; voice?: string };
  try {
    payload = (await request.json()) as { text?: string; rate?: number; voice?: string };
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const text = spokenText(payload.text);
  if (!text) return NextResponse.json({ error: "empty" }, { status: 400 });

  const key = process.env.XAI_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "missing_key" }, { status: 501 });
  }

  const voice = allowGrokVoice(payload.voice);
  const upstream = await grokSpeech(text, voice, spokenSpeed(payload.rate), key);
  if (!upstream) {
    return NextResponse.json({ error: "tts_failed" }, { status: 502 });
  }

  const bytes = await upstream.arrayBuffer();
  const type = upstream.headers.get("content-type") || "audio/mpeg";
  return new Response(bytes, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Schedi-Voice": voice,
    },
  });
}
