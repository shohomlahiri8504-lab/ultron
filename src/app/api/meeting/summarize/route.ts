import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/server/gemini";
import type { MeetingSummaryResult } from "@/types/ultron";

const MEETING_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    decisions: {
      type: "array",
      items: { type: "string" },
    },
    actionItems: {
      type: "array",
      items: {
        type: "object",
        properties: {
          task: { type: "string" },
          owner: { type: "string" },
          due: { type: "string" },
        },
        required: ["task", "owner"],
      },
    },
    memoryFacts: {
      type: "array",
      description:
        "2-5 concise, standalone memory facts extracted from this meeting to store in ULTRON's long-term memory.",
      items: {
        type: "object",
        properties: {
          content: { type: "string" },
          category: {
            type: "string",
            enum: ["meeting", "tasks", "people", "goals", "general"],
          },
          importance: { type: "integer" },
        },
        required: ["content", "category", "importance"],
      },
    },
    spokenWrapUp: {
      type: "string",
      description:
        "A punchy 2-3 sentence verbal briefing from ULTRON to Boss summarizing the meeting.",
    },
  },
  required: [
    "title",
    "summary",
    "decisions",
    "actionItems",
    "memoryFacts",
    "spokenWrapUp",
  ],
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      transcript?: string;
      durationSeconds?: number;
      localNow?: string;
    };

    const transcript = (body.transcript || "").trim();
    if (!transcript) {
      return NextResponse.json(
        { error: "Meeting transcript is empty." },
        { status: 400 }
      );
    }

    const result = await generateStructuredJson<MeetingSummaryResult>({
      input: `Meeting Date/Time: ${body.localNow || new Date().toISOString()}
Duration: ${body.durationSeconds ?? 0} seconds

Transcript (may include English & Hinglish):
${transcript}`,
      systemInstruction:
        "You are ULTRON. Summarize this speaker-call / meeting transcript cleanly for Boss. Extract concrete decisions, action items (with owner and deadline if mentioned), and standalone long-term memory facts. Provide a crisp spokenWrapUp addressing Boss.",
      schema: MEETING_SCHEMA,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Meeting summarization failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
