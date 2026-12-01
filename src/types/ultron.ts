export type MemoryCategory =
  | "name"
  | "goals"
  | "preferences"
  | "people"
  | "tasks"
  | "meeting"
  | "general";

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  source: "auto" | "manual" | "meeting";
  importance: number; // 1-5
  createdAt: string;
  updatedAt: string;
}

export interface ChatActionProposal {
  type: "calendar_create" | "youtube_reply_draft";
  status: "pending" | "approved" | "cancelled" | "error";
  payload: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
  memoriesSaved?: string[];
  citations?: Array<{ title: string; url: string }>;
  action?: ChatActionProposal;
}

export interface GoogleConnectionStatus {
  connected: boolean;
  configured: boolean;
  email?: string;
  name?: string;
  picture?: string;
  scopes: string[];
  canReadYouTube: boolean;
  canWriteYouTube: boolean;
  canReadCalendar: boolean;
  canWriteCalendar: boolean;
}

export interface YouTubeVideoSummary {
  id: string;
  title: string;
  publishedAt: string;
  thumbnailUrl?: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
}

export interface YouTubeCommentSummary {
  id: string;
  videoId: string;
  videoTitle?: string;
  authorDisplayName: string;
  authorProfileImageUrl?: string;
  textDisplay: string;
  likeCount: number;
  publishedAt: string;
}

export interface YouTubeDashboardData {
  channel: {
    id: string;
    title: string;
    customUrl?: string;
    thumbnailUrl?: string;
    subscriberCount: number;
    viewCount: number;
    videoCount: number;
  } | null;
  latestVideos: YouTubeVideoSummary[];
  topComments: YouTubeCommentSummary[];
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  start: string;
  end: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  allDay: boolean;
}

export interface MeetingSummaryResult {
  title: string;
  summary: string;
  decisions: string[];
  actionItems: Array<{
    task: string;
    owner: string;
    due?: string;
  }>;
  memoryFacts: Array<{
    content: string;
    category: MemoryCategory;
    importance: number;
  }>;
  spokenWrapUp: string;
}

export interface MorningBriefResult {
  generatedAt: string;
  disclaimer: string;
  spokenBrief: string;
  calendarSummary: string;
  youtubeSummary: string;
  marketBrief: string;
  watchlist: string[];
  citations: Array<{ title: string; url: string }>;
  searchQueries: string[];
  events: CalendarEventItem[];
  youtube: YouTubeDashboardData["channel"] | null;
}

export type CoreState =
  | "idle"
  | "wake-armed"
  | "listening"
  | "thinking"
  | "speaking"
  | "meeting";
