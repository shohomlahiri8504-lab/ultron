import { NextRequest, NextResponse } from "next/server";
import { generateStructuredJson } from "@/lib/server/gemini";
import {
  fetchYouTubeDashboard,
  getGoogleSession,
  getGoogleStatusFromSession,
  postYouTubeCommentReply,
} from "@/lib/server/google-oauth";

export async function GET() {
  try {
    const session = await getGoogleSession();
    const status = getGoogleStatusFromSession(session);
    if (!session || !status.canReadYouTube) {
      return NextResponse.json(
        { error: "YouTube read permission not connected." },
        { status: 401 }
      );
    }

    const data = await fetchYouTubeDashboard(session);
    return NextResponse.json(data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch YouTube data";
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

    const body = (await req.json()) as {
      action: "ideas" | "draft_reply" | "post_reply";
      commentId?: string;
      commentText?: string;
      authorName?: string;
      videoTitle?: string;
      replyText?: string;
      approved?: boolean;
      nicheHint?: string;
    };

    if (body.action === "ideas") {
      const dashboard = await fetchYouTubeDashboard(session);
      const ideas = await generateStructuredJson<{
        ideas: Array<{
          title: string;
          hook: string;
          angle: string;
          whyItWorks: string;
        }>;
      }>({
        input: `Channel: ${dashboard.channel?.title || "Creator Channel"} (${
          dashboard.channel?.subscriberCount || 0
        } subscribers)
Recent Videos:
${dashboard.latestVideos
  .map((v) => `- "${v.title}" (${v.viewCount} views, ${v.likeCount} likes)`)
  .join("\n")}
Top Audience Comments:
${dashboard.topComments
  .slice(0, 6)
  .map((c) => `- ${c.authorDisplayName}: "${c.textDisplay}"`)
  .join("\n")}
Extra Niche Hint: ${body.nicheHint || "None"}`,
        systemInstruction:
          "You are ULTRON acting as an elite YouTube strategist for Boss. Suggest 5 sharp, high-CTR video ideas & titles tailored to the channel's recent performance and audience comments.",
        schema: {
          type: "object",
          properties: {
            ideas: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  hook: { type: "string" },
                  angle: { type: "string" },
                  whyItWorks: { type: "string" },
                },
                required: ["title", "hook", "angle", "whyItWorks"],
              },
            },
          },
          required: ["ideas"],
        },
      });

      return NextResponse.json(ideas);
    }

    if (body.action === "draft_reply") {
      if (!body.commentText) {
        return NextResponse.json(
          { error: "commentText is required to draft a reply." },
          { status: 400 }
        );
      }

      const drafted = await generateStructuredJson<{
        draftReply: string;
        toneNote: string;
      }>({
        input: `Video: ${body.videoTitle || "Latest Video"}
Viewer (${body.authorName || "Viewer"}): "${body.commentText}"`,
        systemInstruction:
          "Draft a warm, engaging, authentic YouTube creator reply on behalf of Boss. Keep it under 2 sentences. Match English or Hinglish if the viewer wrote in Hinglish.",
        schema: {
          type: "object",
          properties: {
            draftReply: { type: "string" },
            toneNote: { type: "string" },
          },
          required: ["draftReply", "toneNote"],
        },
      });

      return NextResponse.json(drafted);
    }

    if (body.action === "post_reply") {
      if (body.approved !== true) {
        return NextResponse.json(
          {
            error:
              "Explicit user approval (approved: true) is required before posting any YouTube reply.",
          },
          { status: 400 }
        );
      }
      if (!status.canWriteYouTube) {
        return NextResponse.json(
          {
            error:
              "YouTube write permission (youtube.force-ssl) not granted yet. Click 'Enable Write Access' first.",
            needsScopeUpgrade: true,
          },
          { status: 403 }
        );
      }
      if (!body.commentId || !body.replyText?.trim()) {
        return NextResponse.json(
          { error: "commentId and replyText are required." },
          { status: 400 }
        );
      }

      const posted = await postYouTubeCommentReply(
        session,
        body.commentId,
        body.replyText.trim()
      );
      return NextResponse.json({ posted });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "YouTube action failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
