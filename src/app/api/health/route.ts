import { headers } from "next/headers";
import { NextResponse } from "next/server";

export async function GET() {
  await headers();
  return NextResponse.json(
    {
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      elevenLabsConfigured: Boolean(
        process.env.ELEVENLABS_API_KEY?.trim() &&
          process.env.ELEVENLABS_VOICE_ID?.trim()
      ),
      googleOAuthConfigured: Boolean(
        process.env.GOOGLE_CLIENT_ID?.trim() &&
          process.env.GOOGLE_CLIENT_SECRET?.trim()
      ),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
