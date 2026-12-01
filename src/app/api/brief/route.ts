import { NextRequest, NextResponse } from "next/server";
import { generateGroundedText } from "@/lib/server/gemini";
import {
  fetchTodayCalendarEvents,
  fetchYouTubeDashboard,
  getGoogleSession,
  getGoogleStatusFromSession,
} from "@/lib/server/google-oauth";
import type {
  CalendarEventItem,
  MemoryItem,
  MorningBriefResult,
  YouTubeDashboardData,
} from "@/types/ultron";

const DISCLAIMER = "General info, not investment advice";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      watchlist?: string[];
      memories?: MemoryItem[];
      timeZone?: string;
      localNow?: string;
    };

    const timeZone = body.timeZone || "Asia/Kolkata";
    const localNow = body.localNow || new Date().toISOString();
    const watchlist =
      Array.isArray(body.watchlist) && body.watchlist.length > 0
        ? body.watchlist.slice(0, 12)
        : ["NIFTY 50", "RELIANCE.NS", "TCS.NS", "NVDA", "AAPL"];

    const session = await getGoogleSession();
    const status = getGoogleStatusFromSession(session);

    let events: CalendarEventItem[] = [];
    let calendarSummary =
      "Google Calendar is not connected yet. Connect Google in Ops to pull today's meetings.";

    let ytChannel: YouTubeDashboardData["channel"] | null = null;
    let youtubeSummary =
      "YouTube is not connected yet. Connect Google in Ops to pull channel metrics.";

    const tasks: Promise<void>[] = [];

    if (session && status.canReadCalendar) {
      tasks.push(
        fetchTodayCalendarEvents(session, timeZone)
          .then((ev) => {
            events = ev;
            calendarSummary =
              ev.length > 0
                ? ev
                    .map((e) => {
                      const startLabel = e.allDay
                        ? "All day"
                        : new Date(e.start).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone,
                          });
                      return `• ${startLabel} — ${e.summary}`;
                    })
                    .join("\n")
                : "Clear schedule today — zero meetings on primary calendar.";
          })
          .catch(() => {
            calendarSummary = "Unable to load Google Calendar events right now.";
          })
      );
    }

    if (session && status.canReadYouTube) {
      tasks.push(
        fetchYouTubeDashboard(session)
          .then((yt) => {
            ytChannel = yt.channel;
            if (yt.channel) {
              const latest = yt.latestVideos[0];
              youtubeSummary = `${yt.channel.title}: ${yt.channel.subscriberCount.toLocaleString()} subscribers, ${yt.channel.viewCount.toLocaleString()} total views across ${yt.channel.videoCount} videos.${
                latest
                  ? ` Latest upload "${latest.title}" has ${latest.viewCount.toLocaleString()} views & ${latest.commentCount} comments.`
                  : ""
              }`;
            } else {
              youtubeSummary = "No YouTube channel found on this Google account.";
            }
          })
          .catch(() => {
            youtubeSummary = "Unable to load YouTube channel metrics right now.";
          })
      );
    }

    await Promise.all(tasks);

    const memoryHint =
      Array.isArray(body.memories) && body.memories.length > 0
        ? `Boss Context:\n${body.memories
            .slice(0, 8)
            .map((m) => `- ${m.content}`)
            .join("\n")}`
        : "";

    // Use Gemini with Google Search Grounding for live market/watchlist brief
    const grounded = await generateGroundedText({
      input: `Current Local Time: ${localNow} (${timeZone})
Watchlist tickers / indices: ${watchlist.join(", ")}
Today's Calendar Snapshot:
${calendarSummary}
YouTube Snapshot:
${youtubeSummary}
${memoryHint}

Generate a crisp Morning Brief for Boss covering:
1. Pre-market / latest market pulse & key headlines for ONLY the tickers/indices in this watchlist: ${watchlist.join(", ")} (use Google Search for today's / latest session moves and news).
2. A concise 3-4 sentence spoken executive summary ("SPOKEN_BRIEF:") combining Calendar, YouTube numbers, and Market pulse that ULTRON can read aloud to Boss.

Format clearly with two sections:
MARKET_BRIEF:
<bullet points per ticker/index + macro cue>

SPOKEN_BRIEF:
<2-4 punchy sentences calling user Boss, ending with "General info, not investment advice.">`,
      systemInstruction: `You are ULTRON delivering Boss's pre-market Morning Brief. Be crisp, factual, confident, and slightly dramatic. Always include the exact phrase "${DISCLAIMER}". Never fabricate prices or news — rely on Google Search results.`,
      useGoogleSearch: true,
    });

    const rawText = grounded.text || "";
    let marketBrief = rawText;
    let spokenBrief = `Good morning, Boss. Your morning brief is ready. ${DISCLAIMER}.`;

    const spokenMatch = rawText.match(/SPOKEN_BRIEF:\s*([\s\S]*)$/i);
    const marketMatch = rawText.match(
      /MARKET_BRIEF:\s*([\s\S]*?)(?=SPOKEN_BRIEF:|$)/i
    );

    if (marketMatch?.[1]) {
      marketBrief = marketMatch[1].trim();
    }
    if (spokenMatch?.[1]) {
      spokenBrief = spokenMatch[1].trim();
    }

    if (!spokenBrief.toLowerCase().includes("not investment advice")) {
      spokenBrief = `${spokenBrief} ${DISCLAIMER}.`;
    }

    const result: MorningBriefResult = {
      generatedAt: new Date().toISOString(),
      disclaimer: DISCLAIMER,
      spokenBrief,
      calendarSummary,
      youtubeSummary,
      marketBrief,
      watchlist,
      citations: grounded.citations,
      searchQueries: grounded.searchQueries,
      events,
      youtube: ytChannel,
    };

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Morning Brief generation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
