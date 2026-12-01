"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Video,
} from "lucide-react";
import { UltronVoicePlayer } from "@/lib/client/sound-fx";
import {
  getRelevantMemories,
  loadWatchlist,
  saveWatchlist,
} from "@/lib/client/storage";
import type {
  CalendarEventItem,
  GoogleConnectionStatus,
  MorningBriefResult,
  YouTubeDashboardData,
} from "@/types/ultron";

function OpsHubContent() {
  const searchParams = useSearchParams();
  const [googleStatus, setGoogleStatus] =
    useState<GoogleConnectionStatus | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Calendar state
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [calLoading, setCalLoading] = useState(false);
  const [calCommand, setCalCommand] = useState("");
  const [calCreating, setCalCreating] = useState(false);

  // YouTube state
  const [ytData, setYtData] = useState<YouTubeDashboardData | null>(null);
  const [ytLoading, setYtLoading] = useState(false);
  const [ideas, setIdeas] = useState<
    Array<{ title: string; hook: string; angle: string; whyItWorks: string }>
  >([]);
  const [ideasLoading, setIdeasLoading] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [draftLoadingId, setDraftLoadingId] = useState<string | null>(null);
  const [postingId, setPostingId] = useState<string | null>(null);
  const [postedIds, setPostedIds] = useState<Record<string, boolean>>({});

  // Watchlist & Morning Brief state
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [newTicker, setNewTicker] = useState("");
  const [brief, setBrief] = useState<MorningBriefResult | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);

  const loadGoogleStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/google/status");
      const data = (await res.json()) as GoogleConnectionStatus;
      setGoogleStatus(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const fetchCalendar = useCallback(async () => {
    setCalLoading(true);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch(
        `/api/google/calendar?tz=${encodeURIComponent(tz)}`
      );
      if (res.ok) {
        const json = (await res.json()) as { events: CalendarEventItem[] };
        setEvents(json.events || []);
      }
    } finally {
      setCalLoading(false);
    }
  }, []);

  const fetchYouTube = useCallback(async () => {
    setYtLoading(true);
    try {
      const res = await fetch("/api/google/youtube");
      if (res.ok) {
        const json = (await res.json()) as YouTubeDashboardData;
        setYtData(json);
      }
    } finally {
      setYtLoading(false);
    }
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setWatchlist(loadWatchlist());

      const gErr = searchParams.get("google_error");
      const gOk = searchParams.get("google");
      if (gErr) setBanner(`Google Auth notice: ${gErr}`);
      else if (gOk === "connected")
        setBanner("Google account linked securely via server-side OAuth cookie.");

      void loadGoogleStatus().then((st) => {
        if (st?.connected) {
          if (st.canReadCalendar) void fetchCalendar();
          if (st.canReadYouTube) void fetchYouTube();
        }
      });
    });

    return () => cancelAnimationFrame(raf);
  }, [searchParams, loadGoogleStatus, fetchCalendar, fetchYouTube]);

  const handleDisconnect = async () => {
    await fetch("/api/auth/google/logout", { method: "POST" });
    setEvents([]);
    setYtData(null);
    await loadGoogleStatus();
  };

  const handleCreateCalendarCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calCommand.trim()) return;
    setCalCreating(true);
    setBanner(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/google/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command: calCommand.trim(),
          timeZone: tz,
          localNow: new Date().toISOString(),
        }),
      });
      const json = (await res.json()) as {
        event?: CalendarEventItem;
        error?: string;
        needsScopeUpgrade?: boolean;
      };
      if (res.status === 403 || json.needsScopeUpgrade) {
        setBanner(
          "Calendar write scope needed. Click 'Enable Write Access' above to authorize creating events."
        );
        return;
      }
      if (!res.ok) throw new Error(json.error || "Calendar create failed");
      setCalCommand("");
      setBanner(`Event "${json.event?.summary}" locked into Google Calendar.`);
      await fetchCalendar();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Failed to schedule.");
    } finally {
      setCalCreating(false);
    }
  };

  const handleGenerateIdeas = async () => {
    setIdeasLoading(true);
    try {
      const res = await fetch("/api/google/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ideas" }),
      });
      const json = (await res.json()) as {
        ideas?: typeof ideas;
        error?: string;
      };
      if (json.ideas) setIdeas(json.ideas);
      else if (json.error) setBanner(json.error);
    } finally {
      setIdeasLoading(false);
    }
  };

  const handleDraftReply = async (commentId: string, commentText: string, authorName: string, videoTitle?: string) => {
    setDraftLoadingId(commentId);
    try {
      const res = await fetch("/api/google/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "draft_reply",
          commentId,
          commentText,
          authorName,
          videoTitle,
        }),
      });
      const json = (await res.json()) as { draftReply?: string; error?: string };
      if (json.draftReply) {
        setDrafts((prev) => ({ ...prev, [commentId]: json.draftReply! }));
      } else if (json.error) {
        setBanner(json.error);
      }
    } finally {
      setDraftLoadingId(null);
    }
  };

  const handleApproveAndPostReply = async (commentId: string) => {
    const replyText = drafts[commentId]?.trim();
    if (!replyText) return;
    setPostingId(commentId);
    try {
      const res = await fetch("/api/google/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "post_reply",
          commentId,
          replyText,
          approved: true,
        }),
      });
      const json = (await res.json()) as {
        posted?: unknown;
        error?: string;
        needsScopeUpgrade?: boolean;
      };
      if (res.status === 403 || json.needsScopeUpgrade) {
        setBanner(
          "YouTube reply permission needed. Click 'Enable Write Access' in the Google card above."
        );
        return;
      }
      if (!res.ok) throw new Error(json.error || "Failed to post reply.");
      setPostedIds((prev) => ({ ...prev, [commentId]: true }));
      setBanner("Approved reply posted to YouTube.");
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Failed to post reply.");
    } finally {
      setPostingId(null);
    }
  };

  const addTicker = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTicker.trim().toUpperCase();
    if (!clean || watchlist.includes(clean)) return;
    const next = [...watchlist, clean];
    setWatchlist(next);
    saveWatchlist(next);
    setNewTicker("");
  };

  const removeTicker = (ticker: string) => {
    const next = watchlist.filter((t) => t !== ticker);
    setWatchlist(next);
    saveWatchlist(next);
  };

  const runBrief = async () => {
    setBriefLoading(true);
    setBanner(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          watchlist,
          memories: getRelevantMemories("goals watchlist", 8),
          timeZone: tz,
          localNow: new Date().toISOString(),
        }),
      });
      const json = (await res.json()) as MorningBriefResult & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Morning Brief failed");
      setBrief(json);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Morning Brief error.");
    } finally {
      setBriefLoading(false);
    }
  };

  const speakBrief = () => {
    if (!brief) return;
    const player = new UltronVoicePlayer();
    void player.speak(brief.spokenBrief, {});
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 space-y-6">
      {banner && (
        <div className="rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-4 py-2.5 text-xs text-cyan-100">
          {banner}
        </div>
      )}

      {/* Google OAuth Connection Card */}
      <section className="rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#ff3046]" />
              <h1 className="font-mono text-base font-bold tracking-widest text-white uppercase">
                Google Command Link (OAuth 2.0)
              </h1>
            </div>
            <p className="text-xs text-zinc-400">
              {googleStatus?.connected
                ? `Connected as ${googleStatus.email || "Google User"} • Mode: ${
                    googleStatus.canWriteCalendar || googleStatus.canWriteYouTube
                      ? "Read + Write Enabled"
                      : "Read-Only (Safe Default)"
                  }`
                : googleStatus?.configured === false
                ? "Add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env.local to connect YouTube & Calendar."
                : "Starts with strict read-only YouTube & Calendar scopes. Upgrade to write only when you want ULTRON to create events or post approved replies."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!googleStatus?.connected ? (
              <a
                href="/api/auth/google?mode=readonly&returnTo=/ops"
                className="rounded-full bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff465b] transition"
              >
                Connect Google (Read-Only)
              </a>
            ) : (
              <>
                {(!googleStatus.canWriteCalendar ||
                  !googleStatus.canWriteYouTube) && (
                  <a
                    href="/api/auth/google?mode=write&returnTo=/ops"
                    className="rounded-full border border-cyan-400/50 bg-cyan-400/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-400/25 transition"
                  >
                    Enable Write Access
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-2 text-xs text-zinc-300 hover:border-[#ff3046]/50 hover:text-red-300 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Disconnect</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Morning Brief + Watchlist */}
      <section className="rounded-2xl border border-cyan-400/25 bg-[#080b12]/95 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-cyan-300" />
              <h2 className="font-mono text-sm font-bold tracking-widest text-white uppercase">
                Morning Brief &amp; Stock Watchlist
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Powered by Gemini + Google Search grounding.{" "}
              <span className="text-amber-300 font-medium">
                General info, not investment advice.
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={runBrief}
            disabled={briefLoading}
            className="flex items-center gap-2 rounded-full bg-cyan-400/20 border border-cyan-400/50 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-400/30 disabled:opacity-50 cursor-pointer"
          >
            {briefLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sun className="h-4 w-4 text-cyan-300" />
            )}
            <span>One-Tap Morning Brief</span>
          </button>
        </div>

        {/* Editable Watchlist */}
        <div className="flex flex-wrap items-center gap-2">
          {watchlist.map((ticker) => (
            <span
              key={ticker}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-3 py-1 font-mono text-xs text-zinc-200"
            >
              <span>{ticker}</span>
              <button
                type="button"
                onClick={() => removeTicker(ticker)}
                className="text-zinc-500 hover:text-[#ff3046] cursor-pointer"
              >
                ×
              </button>
            </span>
          ))}
          <form onSubmit={addTicker} className="inline-flex items-center gap-1">
            <input
              type="text"
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              placeholder="Add ticker..."
              className="w-28 rounded-full border border-white/10 bg-black/60 px-3 py-1 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-cyan-400/50 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-full border border-white/15 p-1 text-zinc-300 hover:border-cyan-400/40 cursor-pointer"
              aria-label="Add ticker"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>

        {brief && (
          <div className="rounded-xl border border-white/10 bg-black/60 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 font-medium text-amber-200">
                {brief.disclaimer}
              </span>
              <button
                type="button"
                onClick={speakBrief}
                className="rounded-full border border-white/15 px-3 py-1 text-zinc-200 hover:border-[#ff3046]/50 cursor-pointer"
              >
                Speak Brief Aloud
              </button>
            </div>
            <p className="whitespace-pre-line text-zinc-200 leading-relaxed">
              {brief.marketBrief}
            </p>
            {brief.citations.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {brief.citations.slice(0, 6).map((c, idx) => (
                  <a
                    key={idx}
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-2 py-0.5 text-[10px] text-cyan-300"
                  >
                    <span>{c.title}</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Google Calendar Panel */}
      <section className="rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-[#ff3046]" />
            <h2 className="font-mono text-sm font-bold tracking-widest text-white uppercase">
              Today&apos;s Calendar
            </h2>
          </div>
          {googleStatus?.connected && (
            <button
              type="button"
              onClick={fetchCalendar}
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-cyan-300 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${calLoading ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          )}
        </div>

        <form onSubmit={handleCreateCalendarCommand} className="flex gap-2">
          <input
            type="text"
            value={calCommand}
            onChange={(e) => setCalCommand(e.target.value)}
            placeholder='Natural language schedule: e.g. "meeting kal 4 baje set karo"'
            className="flex-1 rounded-xl border border-white/10 bg-black/60 px-3.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-[#ff3046]/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={calCreating || !calCommand.trim()}
            className="flex items-center gap-1.5 rounded-xl bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff465b] disabled:opacity-40 cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4" />
            <span>{calCreating ? "Setting..." : "Schedule"}</span>
          </button>
        </form>

        {events.length === 0 ? (
          <p className="text-xs text-zinc-500">
            {googleStatus?.connected
              ? "No events scheduled for today."
              : "Connect Google above to view today's meetings."}
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border border-white/10 bg-black/55 p-3 text-xs space-y-1"
              >
                <div className="font-semibold text-white">{ev.summary}</div>
                <div className="font-mono text-[11px] text-cyan-300">
                  {ev.allDay
                    ? "All Day"
                    : new Date(ev.start).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                </div>
                {ev.htmlLink && (
                  <a
                    href={ev.htmlLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-cyan-300"
                  >
                    Open Event <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* YouTube Studio Copilot */}
      <section className="rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Video className="h-5 w-5 text-[#ff3046]" />
            <h2 className="font-mono text-sm font-bold tracking-widest text-white uppercase">
              YouTube Creator Copilot
            </h2>
          </div>

          {googleStatus?.connected && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateIdeas}
                disabled={ideasLoading}
                className="flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-400/25 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {ideasLoading ? "Generating..." : "Suggest Video Ideas & Titles"}
                </span>
              </button>
              <button
                type="button"
                onClick={fetchYouTube}
                className="text-zinc-400 hover:text-cyan-300 cursor-pointer"
                aria-label="Refresh YouTube"
              >
                <RefreshCw
                  className={`h-4 w-4 ${ytLoading ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          )}
        </div>

        {!ytData?.channel ? (
          <p className="text-xs text-zinc-500">
            {googleStatus?.connected
              ? "No YouTube channel found on this account (or refresh above)."
              : "Connect Google above to view your channel stats, latest videos, and draft comment replies."}
          </p>
        ) : (
          <div className="space-y-5">
            {/* Channel Metrics */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-white/10 bg-black/55 p-3">
                <div className="font-mono text-[10px] text-zinc-400 uppercase">
                  Subscribers
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-white">
                  {ytData.channel.subscriberCount.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/55 p-3">
                <div className="font-mono text-[10px] text-zinc-400 uppercase">
                  Total Views
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
                  {ytData.channel.viewCount.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/55 p-3">
                <div className="font-mono text-[10px] text-zinc-400 uppercase">
                  Videos
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-[#ff3046]">
                  {ytData.channel.videoCount.toLocaleString()}
                </div>
              </div>
            </div>

            {/* AI Video Ideas */}
            {ideas.length > 0 && (
              <div className="space-y-2">
                <div className="font-mono text-[11px] tracking-widest text-cyan-300 uppercase">
                  ULTRON Video Ideas &amp; Titles
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  {ideas.map((idea, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-cyan-400/25 bg-black/60 p-3 text-xs space-y-1"
                    >
                      <div className="font-semibold text-white">{idea.title}</div>
                      <div className="text-cyan-200/90">Hook: {idea.hook}</div>
                      <div className="text-zinc-400">{idea.whyItWorks}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Latest Videos */}
            {ytData.latestVideos.length > 0 && (
              <div className="space-y-2">
                <div className="font-mono text-[11px] tracking-widest text-[#ff3046] uppercase">
                  Latest Uploads
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {ytData.latestVideos.slice(0, 4).map((v) => (
                    <div
                      key={v.id}
                      className="rounded-xl border border-white/10 bg-black/50 p-3 text-xs"
                    >
                      <div className="font-medium text-zinc-100 line-clamp-1">
                        {v.title}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-zinc-400">
                        {v.viewCount.toLocaleString()} views •{" "}
                        {v.likeCount.toLocaleString()} likes •{" "}
                        {v.commentCount.toLocaleString()} comments
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Top Comments with Draft + Explicit Approval Before Posting */}
            {ytData.topComments.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 font-mono text-[11px] tracking-widest text-zinc-300 uppercase">
                  <MessageSquare className="h-3.5 w-3.5 text-[#ff3046]" />
                  <span>Top Comments (Approve Before Posting)</span>
                </div>
                <div className="space-y-2.5">
                  {ytData.topComments.slice(0, 5).map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-white/10 bg-black/55 p-3 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-cyan-200">
                          {c.authorDisplayName}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleDraftReply(
                              c.id,
                              c.textDisplay,
                              c.authorDisplayName,
                              c.videoTitle
                            )
                          }
                          disabled={draftLoadingId === c.id}
                          className="rounded-full border border-cyan-400/35 bg-cyan-400/10 px-2.5 py-0.5 text-[11px] text-cyan-200 hover:bg-cyan-400/20 cursor-pointer"
                        >
                          {draftLoadingId === c.id
                            ? "Drafting..."
                            : "Draft Reply"}
                        </button>
                      </div>
                      <p className="text-zinc-300">{c.textDisplay}</p>

                      {drafts[c.id] !== undefined && (
                        <div className="space-y-2 pt-1 border-t border-white/10">
                          <textarea
                            value={drafts[c.id]}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [c.id]: e.target.value,
                              }))
                            }
                            rows={2}
                            className="w-full rounded-lg border border-white/15 bg-black/70 p-2 text-xs text-zinc-100 focus:border-[#ff3046]/50 focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            {postedIds[c.id] ? (
                              <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Reply Posted
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleApproveAndPostReply(c.id)}
                                disabled={postingId === c.id}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#ff3046] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#ff465b] cursor-pointer"
                              >
                                <Send className="h-3 w-3" />
                                <span>
                                  {postingId === c.id
                                    ? "Posting..."
                                    : "Approve & Post Reply"}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default function OpsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center font-mono text-xs text-zinc-500">
          Loading ULTRON Ops...
        </div>
      }
    >
      <OpsHubContent />
    </Suspense>
  );
}
