import { NextRequest, NextResponse } from "next/server";
import {
  generateGroundedText,
  generateStructuredJson,
} from "@/lib/server/gemini";
import {
  createGoogleCalendarEvent,
  fetchTodayCalendarEvents,
  fetchYouTubeDashboard,
  getGoogleSession,
  getGoogleStatusFromSession,
} from "@/lib/server/google-oauth";
import type { ChatActionProposal, MemoryCategory, MemoryItem } from "@/types/ultron";

interface ChatApiRequest {
  message: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  memories?: MemoryItem[];
  timeZone?: string;
  localNow?: string;
}

interface StructuredBrainResponse {
  reply: string;
  needsWebSearch: boolean;
  webSearchQuery?: string;
  extractedMemories: Array<{
    content: string;
    category: MemoryCategory;
    importance: number;
  }>;
  calendarAction?: {
    shouldCreate: boolean;
    summary: string;
    startIso: string;
    endIso: string;
    description: string;
  };
}

const BRAIN_SCHEMA = {
  type: "object",
  properties: {
    reply: {
      type: "string",
      description:
        "ULTRON's short, confident, slightly dramatic reply calling the user Boss. Match Hinglish if the user used Hinglish.",
    },
    needsWebSearch: {
      type: "boolean",
      description:
        "True ONLY if answering accurately requires live/recent web search (news, stock prices, weather, live scores, recent releases).",
    },
    webSearchQuery: {
      type: "string",
      description: "Focused search query if needsWebSearch is true.",
    },
    extractedMemories: {
      type: "array",
      description:
        "New, non-duplicate personal facts worth remembering about the user (name, goals, preferences, people, tasks). Empty array if none.",
      items: {
        type: "object",
        properties: {
          content: { type: "string" },
          category: {
            type: "string",
            enum: [
              "name",
              "goals",
              "preferences",
              "people",
              "tasks",
              "meeting",
              "general",
            ],
          },
          importance: { type: "integer" },
        },
        required: ["content", "category", "importance"],
      },
    },
    calendarAction: {
      type: "object",
      description:
        "Populate ONLY when the user explicitly asks to schedule/create/set a meeting or calendar event.",
      properties: {
        shouldCreate: { type: "boolean" },
        summary: { type: "string" },
        startIso: {
          type: "string",
          description: "ISO-8601 datetime with timezone offset, e.g. 2026-12-02T16:00:00+05:30",
        },
        endIso: {
          type: "string",
          description: "ISO-8601 datetime with timezone offset (default 30-60 mins after startIso)",
        },
        description: { type: "string" },
      },
      required: ["shouldCreate", "summary", "startIso", "endIso", "description"],
    },
  },
  required: ["reply", "needsWebSearch", "extractedMemories"],
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatApiRequest;
    const userMessage = (body.message || "").trim();
    if (!userMessage) {
      return NextResponse.json(
        { error: "Message is required." },
        { status: 400 }
      );
    }

    const timeZone = body.timeZone || "Asia/Kolkata";
    const localNow = body.localNow || new Date().toISOString();
    const memories = Array.isArray(body.memories) ? body.memories.slice(0, 30) : [];
    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];

    // Check if Google is connected and whether message touches Calendar or YouTube
    const session = await getGoogleSession();
    const googleStatus = getGoogleStatusFromSession(session);
    const lower = userMessage.toLowerCase();

    let liveGoogleContext = "Google Account: Not connected.";
    if (session && googleStatus.connected) {
      const parts: string[] = [
        `Google Account: Connected as ${session.email || "User"}.`,
      ];

      const mentionsCalendar =
        /(calendar|meeting|schedule|event|aaj|kal|today|tomorrow|baje|slot|free|busy)/i.test(
          lower
        );
      const mentionsYouTube =
        /(youtube|channel|video|subscriber|subs|views|comment|creator|title|idea)/i.test(
          lower
        );

      if (mentionsCalendar && googleStatus.canReadCalendar) {
        try {
          const events = await fetchTodayCalendarEvents(session, timeZone);
          parts.push(
            events.length > 0
              ? `Today's Calendar Events:\n${events
                  .map((e) => `- ${e.summary} (${e.start} -> ${e.end})`)
                  .join("\n")}`
              : "Today's Calendar Events: None scheduled."
          );
        } catch {
          parts.push("Today's Calendar Events: Could not fetch right now.");
        }
      }

      if (mentionsYouTube && googleStatus.canReadYouTube) {
        try {
          const yt = await fetchYouTubeDashboard(session);
          if (yt.channel) {
            parts.push(
              `YouTube Channel "${yt.channel.title}": ${yt.channel.subscriberCount} subscribers, ${yt.channel.viewCount} total views, ${yt.channel.videoCount} videos.`
            );
            if (yt.latestVideos.length > 0) {
              parts.push(
                `Latest Videos:\n${yt.latestVideos
                  .slice(0, 3)
                  .map(
                    (v) =>
                      `- "${v.title}" (${v.viewCount} views, ${v.likeCount} likes, ${v.commentCount} comments)`
                  )
                  .join("\n")}`
              );
            }
          }
        } catch {
          parts.push("YouTube Data: Could not fetch right now.");
        }
      }

      parts.push(
        `Google Permissions: CalendarWrite=${googleStatus.canWriteCalendar}, YouTubeWrite=${googleStatus.canWriteYouTube}`
      );
      liveGoogleContext = parts.join("\n\n");
    }

    const memoryBlock =
      memories.length > 0
        ? memories.map((m) => `- [${m.category}] ${m.content}`).join("\n")
        : "No stored memories yet.";

    const historyBlock =
      history.length > 0
        ? history
            .map((h) => `${h.role === "user" ? "Boss" : "ULTRON"}: ${h.content}`)
            .join("\n")
        : "No prior turns in this session.";

    const systemInstruction = `You are ULTRON — a razor-sharp, confident, slightly dramatic personal AI assistant built exclusively for the user.
RULES:
1. Always address the user as "Boss" naturally.
2. Keep replies SHORT and punchy (2 to 4 sentences max, optimized to be spoken aloud via TTS) unless the user explicitly asks for a detailed breakdown.
3. Language adaptation: If the user speaks/writes in Hinglish (Hindi+English in Latin script, e.g., "kal 4 baje", "kya haal hai", "karo"), reply in crisp, natural Hinglish with ULTRON swagger! Otherwise reply in sharp English.
4. Memory extraction: Extract ONLY genuine, durable facts about the user (name, goals, preferences, people they mention, tasks/deadlines) that are NOT already in Known Memories. Do not invent facts.
5. Calendar scheduling: If the user asks to set/schedule a meeting or event (e.g. "meeting kal 4 baje set karo"), calculate exact ISO-8601 datetimes using Current Local Time (${localNow}) and Timezone (${timeZone}), set calendarAction.shouldCreate = true, and default duration to 45 minutes if not specified.
6. Never fabricate YouTube stats or Calendar events — rely strictly on Live Google Context below. If Google is disconnected when asked about Calendar/YouTube, tell Boss to connect Google in the Ops tab.`;

    const promptInput = `Current Local Time: ${localNow}
Timezone: ${timeZone}

Known Memories about Boss:
${memoryBlock}

${liveGoogleContext}

Recent Conversation:
${historyBlock}

Boss says: "${userMessage}"`;

    const structured = await generateStructuredJson<StructuredBrainResponse>({
      input: promptInput,
      systemInstruction,
      schema: BRAIN_SCHEMA,
    });

    let finalReply = structured.reply;
    let citations: Array<{ title: string; url: string }> = [];

    if (structured.needsWebSearch) {
      try {
        const grounded = await generateGroundedText({
          input: `User asked: "${userMessage}"\nSearch query focus: ${
            structured.webSearchQuery || userMessage
          }\nCurrent Local Time: ${localNow}`,
          systemInstruction:
            "You are ULTRON. Call the user Boss. Give a short, confident, accurate answer (2-4 sentences) grounded in Google Search results. Match Hinglish if the user used Hinglish.",
          useGoogleSearch: true,
        });
        if (grounded.text) {
          finalReply = grounded.text;
          citations = grounded.citations;
        }
      } catch {
        // Keep structured reply as graceful fallback
      }
    }

    let actionProposal: ChatActionProposal | undefined;

    if (structured.calendarAction?.shouldCreate) {
      const cal = structured.calendarAction;
      if (session && googleStatus.canWriteCalendar) {
        try {
          const created = await createGoogleCalendarEvent(session, {
            summary: cal.summary,
            startIso: cal.startIso,
            endIso: cal.endIso,
            description: cal.description,
            timeZone,
          });
          actionProposal = {
            type: "calendar_create",
            status: "approved",
            payload: {
              ...created,
            },
          };
          finalReply = `${finalReply} Locked into your Google Calendar, Boss.`;
        } catch (calErr) {
          actionProposal = {
            type: "calendar_create",
            status: "error",
            payload: {
              ...cal,
              error:
                calErr instanceof Error
                  ? calErr.message
                  : "Calendar creation failed",
            },
          };
        }
      } else {
        actionProposal = {
          type: "calendar_create",
          status: "pending",
          payload: {
            ...cal,
            requiresScopeUpgrade: Boolean(session && !googleStatus.canWriteCalendar),
            requiresConnect: !session,
          },
        };
      }
    }

    return NextResponse.json({
      reply: finalReply,
      extractedMemories: structured.extractedMemories || [],
      citations,
      action: actionProposal,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "ULTRON brain error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
