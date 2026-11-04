import { NextResponse } from "next/server";
import { intentFromModel, voiceContextPrompt, type VoiceContext, type VoiceIntent } from "@/lib/voice";

export const runtime = "nodejs";

type Body = {
  transcript: string;
  context: VoiceContext;
  fallback: VoiceIntent;
};

export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const fallback = body.fallback;
  const key = process.env.ANTHROPIC_API_KEY || process.env.API_KEY;
  if (!key || !body.transcript?.trim()) {
    return NextResponse.json({ ok: true, intent: fallback });
  }

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 600,
        messages: [{ role: "user", content: voiceContextPrompt(body.context, body.transcript) }],
      }),
    });
    if (!response.ok) {
      return NextResponse.json({ ok: true, intent: fallback });
    }
    const payload = (await response.json()) as {
      content?: { type: string; text?: string }[];
    };
    const text = payload.content?.find((part) => part.type === "text")?.text ?? "";
    return NextResponse.json({ ok: true, intent: intentFromModel(text, fallback) });
  } catch {
    return NextResponse.json({ ok: true, intent: fallback });
  }
}
