import { cookies } from "next/headers";
import { decryptJson, encryptJson } from "./crypto";
import type {
  CalendarEventItem,
  GoogleConnectionStatus,
  YouTubeCommentSummary,
  YouTubeDashboardData,
  YouTubeVideoSummary,
} from "@/types/ultron";

export const GOOGLE_SESSION_COOKIE = "ultron_google_session";

export const GOOGLE_READONLY_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
];

export const GOOGLE_WRITE_SCOPES = [
  ...GOOGLE_READONLY_SCOPES,
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

export interface GoogleTokenSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scopes: string[];
  email?: string;
  name?: string;
  picture?: string;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

export function getGoogleRedirectUri(requestUrl?: string): string {
  if (process.env.GOOGLE_REDIRECT_URI?.trim()) {
    return process.env.GOOGLE_REDIRECT_URI.trim();
  }
  if (requestUrl) {
    const url = new URL(requestUrl);
    return `${url.origin}/api/auth/google/callback`;
  }
  return "http://localhost:3000/api/auth/google/callback";
}

export function buildGoogleAuthUrl(options: {
  mode: "readonly" | "write";
  state: string;
  requestUrl?: string;
}): string {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error("GOOGLE_CLIENT_ID is not configured.");
  }
  const scopes =
    options.mode === "write" ? GOOGLE_WRITE_SCOPES : GOOGLE_READONLY_SCOPES;
  const redirectUri = getGoogleRedirectUri(options.requestUrl);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    state: options.state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCodeForSession(
  code: string,
  requestUrl?: string
): Promise<GoogleTokenSession> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth client credentials are not configured.");
  }

  const redirectUri = getGoogleRedirectUri(requestUrl);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google token exchange failed: ${errText}`);
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };

  let email: string | undefined;
  let name: string | undefined;
  let picture: string | undefined;

  try {
    const userRes = await fetch(
      "https://www.googleapis.com/oauth2/v2/userinfo",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }
    );
    if (userRes.ok) {
      const profile = (await userRes.json()) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      email = profile.email;
      name = profile.name;
      picture = profile.picture;
    }
  } catch {
    // Non-fatal if userinfo fails
  }

  return {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
    scopes: (tokenJson.scope || "").split(" ").filter(Boolean),
    email,
    name,
    picture,
  };
}

export async function saveGoogleSessionCookie(session: GoogleTokenSession) {
  const cookieStore = await cookies();
  const encrypted = encryptJson(session);
  cookieStore.set(GOOGLE_SESSION_COOKIE, encrypted, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  });
}

export async function clearGoogleSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(GOOGLE_SESSION_COOKIE);
}

export async function getGoogleSession(): Promise<GoogleTokenSession | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(GOOGLE_SESSION_COOKIE)?.value;
  if (!raw) return null;

  const session = decryptJson<GoogleTokenSession>(raw);
  if (!session) return null;

  // Refresh if token expires within 2 minutes
  if (session.expiresAt - Date.now() < 120_000 && session.refreshToken) {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (clientId && clientSecret) {
      try {
        const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: session.refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (refreshRes.ok) {
          const refreshed = (await refreshRes.json()) as {
            access_token: string;
            expires_in?: number;
            scope?: string;
          };
          const updated: GoogleTokenSession = {
            ...session,
            accessToken: refreshed.access_token,
            expiresAt: Date.now() + (refreshed.expires_in ?? 3600) * 1000,
            scopes: refreshed.scope
              ? refreshed.scope.split(" ").filter(Boolean)
              : session.scopes,
          };
          try {
            await saveGoogleSessionCookie(updated);
          } catch {
            // Read-only context fallback
          }
          return updated;
        }
      } catch {
        // Fall through and return existing session
      }
    }
  }

  return session;
}

export function getGoogleStatusFromSession(
  session: GoogleTokenSession | null
): GoogleConnectionStatus {
  const configured = isGoogleOAuthConfigured();
  if (!session) {
    return {
      connected: false,
      configured,
      scopes: [],
      canReadYouTube: false,
      canWriteYouTube: false,
      canReadCalendar: false,
      canWriteCalendar: false,
    };
  }

  const scopes = session.scopes || [];
  const hasScope = (s: string) => scopes.includes(s);

  return {
    connected: true,
    configured,
    email: session.email,
    name: session.name,
    picture: session.picture,
    scopes,
    canReadYouTube:
      hasScope("https://www.googleapis.com/auth/youtube.readonly") ||
      hasScope("https://www.googleapis.com/auth/youtube.force-ssl"),
    canWriteYouTube: hasScope("https://www.googleapis.com/auth/youtube.force-ssl"),
    canReadCalendar:
      hasScope("https://www.googleapis.com/auth/calendar.readonly") ||
      hasScope("https://www.googleapis.com/auth/calendar.events") ||
      hasScope("https://www.googleapis.com/auth/calendar"),
    canWriteCalendar:
      hasScope("https://www.googleapis.com/auth/calendar.events") ||
      hasScope("https://www.googleapis.com/auth/calendar"),
  };
}

export async function fetchTodayCalendarEvents(
  session: GoogleTokenSession,
  timeZone = "Asia/Kolkata"
): Promise<CalendarEventItem[]> {
  // Compute today's midnight-to-midnight in the caller's timezone
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateStr = formatter.format(now); // YYYY-MM-DD

  // Determine timezone offset string via Intl
  const offsetParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
  }).formatToParts(now);
  const tzPart =
    offsetParts.find((p) => p.type === "timeZoneName")?.value || "GMT+0";
  const match = tzPart.match(/GMT([+-]\d{1,2})(?::?(\d{2}))?/);
  let offsetStr = "+00:00";
  if (match) {
    const sign = match[1].startsWith("-") ? "-" : "+";
    const hrs = match[1].replace(/[+-]/, "").padStart(2, "0");
    const mins = (match[2] || "00").padStart(2, "0");
    offsetStr = `${sign}${hrs}:${mins}`;
  }

  const timeMin = `${dateStr}T00:00:00${offsetStr}`;
  const timeMax = `${dateStr}T23:59:59${offsetStr}`;

  const url = new URL(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events"
  );
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "20");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${session.accessToken}` },
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Calendar API error (${res.status}): ${txt}`);
  }

  const json = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      htmlLink?: string;
      hangoutLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  return (json.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || "(Untitled Event)",
    description: ev.description,
    location: ev.location,
    htmlLink: ev.htmlLink,
    hangoutLink: ev.hangoutLink,
    start: ev.start?.dateTime || ev.start?.date || "",
    end: ev.end?.dateTime || ev.end?.date || "",
    allDay: Boolean(ev.start?.date && !ev.start?.dateTime),
  }));
}

export async function createGoogleCalendarEvent(
  session: GoogleTokenSession,
  event: {
    summary: string;
    startIso: string;
    endIso: string;
    description?: string;
    location?: string;
    timeZone?: string;
  }
): Promise<CalendarEventItem> {
  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: event.summary,
        description: event.description || "Scheduled via ULTRON Voice AI",
        location: event.location,
        start: {
          dateTime: event.startIso,
          timeZone: event.timeZone || "Asia/Kolkata",
        },
        end: {
          dateTime: event.endIso,
          timeZone: event.timeZone || "Asia/Kolkata",
        },
      }),
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Calendar create error (${res.status}): ${txt}`);
  }

  const created = (await res.json()) as {
    id: string;
    summary?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    hangoutLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  };

  return {
    id: created.id,
    summary: created.summary || event.summary,
    description: created.description,
    location: created.location,
    htmlLink: created.htmlLink,
    hangoutLink: created.hangoutLink,
    start: created.start?.dateTime || event.startIso,
    end: created.end?.dateTime || event.endIso,
    allDay: false,
  };
}

export async function fetchYouTubeDashboard(
  session: GoogleTokenSession
): Promise<YouTubeDashboardData> {
  const headers = { Authorization: `Bearer ${session.accessToken}` };

  const chanUrl =
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true";
  const chanRes = await fetch(chanUrl, { headers });

  if (!chanRes.ok) {
    const txt = await chanRes.text();
    throw new Error(`YouTube Channels API error (${chanRes.status}): ${txt}`);
  }

  const chanJson = (await chanRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
  };

  const ch = chanJson.items?.[0];
  if (!ch) {
    return { channel: null, latestVideos: [], topComments: [] };
  }

  const channel: YouTubeDashboardData["channel"] = {
    id: ch.id,
    title: ch.snippet?.title || "My Channel",
    customUrl: ch.snippet?.customUrl,
    thumbnailUrl:
      ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url,
    subscriberCount: Number(ch.statistics?.subscriberCount || 0),
    viewCount: Number(ch.statistics?.viewCount || 0),
    videoCount: Number(ch.statistics?.videoCount || 0),
  };

  const uploadsId = ch.contentDetails?.relatedPlaylists?.uploads;
  let latestVideos: YouTubeVideoSummary[] = [];
  const videoTitleMap = new Map<string, string>();

  if (uploadsId) {
    const plUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(uploadsId)}&maxResults=6`;
    const plRes = await fetch(plUrl, { headers });
    if (plRes.ok) {
      const plJson = (await plRes.json()) as {
        items?: Array<{
          contentDetails?: { videoId?: string };
          snippet?: { title?: string };
        }>;
      };
      const videoIds = (plJson.items || [])
        .map((i) => i.contentDetails?.videoId)
        .filter((id): id is string => Boolean(id));

      if (videoIds.length > 0) {
        const vidUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(videoIds.join(","))}`;
        const vidRes = await fetch(vidUrl, { headers });
        if (vidRes.ok) {
          const vidJson = (await vidRes.json()) as {
            items?: Array<{
              id: string;
              snippet?: {
                title?: string;
                publishedAt?: string;
                thumbnails?: { medium?: { url?: string } };
              };
              statistics?: {
                viewCount?: string;
                likeCount?: string;
                commentCount?: string;
              };
            }>;
          };
          latestVideos = (vidJson.items || []).map((v) => {
            const title = v.snippet?.title || "Untitled Video";
            videoTitleMap.set(v.id, title);
            return {
              id: v.id,
              title,
              publishedAt: v.snippet?.publishedAt || "",
              thumbnailUrl: v.snippet?.thumbnails?.medium?.url,
              viewCount: Number(v.statistics?.viewCount || 0),
              likeCount: Number(v.statistics?.likeCount || 0),
              commentCount: Number(v.statistics?.commentCount || 0),
            };
          });
        }
      }
    }
  }

  let topComments: YouTubeCommentSummary[] = [];
  const cmUrl = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&allThreadsRelatedToChannelId=${encodeURIComponent(channel.id)}&order=relevance&maxResults=10&textFormat=plainText`;
  const cmRes = await fetch(cmUrl, { headers });
  if (cmRes.ok) {
    const cmJson = (await cmRes.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          videoId?: string;
          topLevelComment?: {
            id: string;
            snippet?: {
              authorDisplayName?: string;
              authorProfileImageUrl?: string;
              textDisplay?: string;
              likeCount?: number;
              publishedAt?: string;
            };
          };
        };
      }>;
    };

    topComments = (cmJson.items || []).map((t) => {
      const top = t.snippet?.topLevelComment;
      const vidId = t.snippet?.videoId || "";
      return {
        id: top?.id || t.id,
        videoId: vidId,
        videoTitle: videoTitleMap.get(vidId),
        authorDisplayName:
          top?.snippet?.authorDisplayName || "Viewer",
        authorProfileImageUrl: top?.snippet?.authorProfileImageUrl,
        textDisplay: top?.snippet?.textDisplay || "",
        likeCount: Number(top?.snippet?.likeCount || 0),
        publishedAt: top?.snippet?.publishedAt || "",
      };
    });
  }

  return { channel, latestVideos, topComments };
}

export async function postYouTubeCommentReply(
  session: GoogleTokenSession,
  parentCommentId: string,
  textOriginal: string
): Promise<{ id: string; textOriginal: string }> {
  const res = await fetch(
    "https://www.googleapis.com/youtube/v3/comments?part=snippet",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        snippet: {
          parentId: parentCommentId,
          textOriginal,
        },
      }),
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`YouTube post reply error (${res.status}): ${txt}`);
  }

  const created = (await res.json()) as {
    id: string;
    snippet?: { textOriginal?: string };
  };
  return {
    id: created.id,
    textOriginal: created.snippet?.textOriginal || textOriginal,
  };
}
