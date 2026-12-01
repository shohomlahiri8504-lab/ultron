import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
    const modelId =
      process.env.ELEVENLABS_MODEL_ID?.trim() || "eleven_multilingual_v2";

    if (!apiKey || !voiceId) {
      return NextResponse.json(
        {
          error:
            "ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID is not configured on the server.",
          unconfigured: true,
        },
        { status: 503 }
      );
    }

    const body = (await req.json()) as { text?: string };
    const text = (body.text || "").trim();
    if (!text) {
      return NextResponse.json(
        { error: "Text is required for speech synthesis." },
        { status: 400 }
      );
    }

    // Limit excessively long reads to keep latency snappy
    const clippedText = text.slice(0, 1800);

    const elevenUrl = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      voiceId
    )}/stream?output_format=mp3_44100_128&optimize_streaming_latency=3`;

    const upstream = await fetch(elevenUrl, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: clippedText,
        model_id: modelId,
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.8,
          style: 0.35,
          use_speaker_boost: true,
        },
      }),
    });

    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => "Unknown ElevenLabs error");
      return NextResponse.json(
        { error: `ElevenLabs TTS error (${upstream.status}): ${detail}` },
        { status: upstream.status || 502 }
      );
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        "Transfer-Encoding": "chunked",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "TTS route failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
