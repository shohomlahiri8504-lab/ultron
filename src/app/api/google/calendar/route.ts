import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/server/gemini";
import {
  createGoogleCalendarEvent,
  fetchTodayCalendarEvents,
  getGoogleSession,
  getGoogleStatusFromSession,
} from "@/lib/server/google-oauth";

export async function GET(req: NextRequest) {
  try {
    const session = await getGoogleSession();
    const status = getGoogleStatusFromSession(session);
    if (!session || !status.canReadCalendar) {
      return NextResponse.json(
        { error: "Google Calendar read permission not connected." },
        { status: 401 }
      );
    }

    const timeZone =
      req.nextUrl.searchParams.get("tz") || "Asia/Kolkata";
    const events = await fetchTodayCalendarEvents(session, timeZone);
    return NextResponse.json({ events });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch calendar";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getGoogleSession();
    const status = getGoogleStatusFromSession(session);
    if (!session) {
      return NextResponse.json(
        { error: "Google account not connected." },
        { status: 401 }
      );
    }
    if (!status.canWriteCalendar) {
      return NextResponse.json(
        {
          error:
            "Calendar write permission not granted yet. Click 'Enable Write Access' in Ops.",
          needsScopeUpgrade: true,
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      command?: string;
      summary?: string;
      startIso?: string;
      endIso?: string;
      description?: string;
      timeZone?: string;
      localNow?: string;
    };

    const timeZone = body.timeZone || "Asia/Kolkata";
    let summary = body.summary;
    let startIso = body.startIso;
    let endIso = body.endIso;
    let description = body.description;

    // Support natural-language Hinglish/English event creation e.g. "meeting kal 4 baje set karo"
    if (body.command && (!summary || !startIso)) {
      const localNow = body.localNow || new Date().toISOString();
      const parsed = await generateStructuredJson<{
        summary: string;
        startIso: string;
        endIso: string;
        description: string;
      }>({
        input: `Current Local Time: ${localNow}\nTimezone: ${timeZone}\nUser Command: "${body.command}"`,
        systemInstruction:
          "Parse the user's English or Hinglish calendar command into exact ISO-8601 startIso and endIso with timezone offset. Default duration is 45 minutes if not specified.",
        schema: {
          type: "object",
          properties: {
            summary: { type: "string" },
            startIso: { type: "string" },
            endIso: { type: "string" },
            description: { type: "string" },
          },
          required: ["summary", "startIso", "endIso", "description"],
        },
      });
      summary = parsed.summary;
      startIso = parsed.startIso;
      endIso = parsed.endIso;
      description = parsed.description;
    }

    if (!summary || !startIso || !endIso) {
      return NextResponse.json(
        { error: "summary, startIso, and endIso are required." },
        { status: 400 }
      );
    }

    const created = await createGoogleCalendarEvent(session, {
      summary,
      startIso,
      endIso,
      description,
      timeZone,
    });

    return NextResponse.json({ event: created });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create event";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
