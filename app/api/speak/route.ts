import { spawn } from "child_process";
import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

function spokenText(value: unknown): string {
  return String(value ?? "")
    .replace(/[^\w\s.,?!:;'"\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

const SAY_VOICES = ["Leo", "Samantha", "Karen", "Moira", "Victoria", "Allison"];

function spokenVoice(value: unknown): string {
  const wanted = String(value ?? "").trim();
  if (wanted && SAY_VOICES.some((name) => wanted.toLowerCase().includes(name.toLowerCase()))) {
    const match = SAY_VOICES.find((name) => wanted.toLowerCase().includes(name.toLowerCase()));
    return match || "Leo";
  }
  if (/^[A-Za-z][A-Za-z0-9 .()-]{0,60}$/.test(wanted)) {
    return wanted.split("(")[0].trim() || "Leo";
  }
  return "Leo";
}

function runSay(file: string, text: string, voice: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn("say", ["-v", voice, "-o", file, "--data-format=LEI16@22050", text], {
      stdio: "ignore",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`say exited ${code}`));
    });
  });
}

export async function POST(request: Request) {
  let body: { text?: string; voice?: string };
  try {
    body = (await request.json()) as { text?: string; voice?: string };
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const text = spokenText(body.text);
  if (!text) return NextResponse.json({ error: "empty" }, { status: 400 });
  if (process.platform !== "darwin") {
    return NextResponse.json({ error: "no_tts" }, { status: 501 });
  }

  const dir = await mkdtemp(join(tmpdir(), "schedi-say-"));
  const file = join(dir, "speech.wav");
  try {
    const voice = spokenVoice(body.voice);
    try {
      await runSay(file, text, voice);
    } catch (error) {
      if (voice === "Samantha") throw error;
      await runSay(file, text, "Samantha");
    }
    const bytes = await readFile(file);
    return new Response(bytes, {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "say_failed" }, { status: 500 });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
