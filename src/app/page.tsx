"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Square,
  Sun,
  Volume2,
  VolumeX,
  Waves,
} from "lucide-react";
import { UltronCore } from "@/components/UltronCore";
import { playTone, UltronVoicePlayer } from "@/lib/client/sound-fx";
import {
  addOrMergeMemories,
  getRelevantMemories,
  loadChatHistory,
  loadVoiceSettings,
  loadWatchlist,
  saveChatHistory,
  saveVoiceSettings,
  type VoiceSettings,
} from "@/lib/client/storage";
import type {
  ChatMessage,
  CoreState,
  MeetingSummaryResult,
  MemoryCategory,
  MorningBriefResult,
} from "@/types/ultron";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function extractWakeCommand(transcript: string): {
  triggered: boolean;
  command: string;
} {
  const regex = /\b(?:hey|ok|okay|yo|hi|a)\s+ultron\b[\s,.:!?-]*(.*)$/i;
  const match = transcript.match(regex);
  if (match) {
    return { triggered: true, command: (match[1] || "").trim() };
  }
  if (/\bultron\b/i.test(transcript) && transcript.trim().split(/\s+/).length <= 3) {
    return { triggered: true, command: "" };
  }
  return { triggered: false, command: "" };
}

export default function HomePage() {
  const [coreState, setCoreState] = useState<CoreState>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [settings, setSettings] = useState<VoiceSettings>({
    speechLang: "en-IN",
    wakeWordEnabled: false,
    autoSpeak: true,
  });
  const [speechSupported, setSpeechSupported] = useState(true);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [health, setHealth] = useState<{
    geminiConfigured: boolean;
    elevenLabsConfigured: boolean;
    googleOAuthConfigured: boolean;
  } | null>(null);

  // Meeting Mode state
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [meetingActive, setMeetingActive] = useState(false);
  const [meetingTranscript, setMeetingTranscript] = useState("");
  const [meetingInterim, setMeetingInterim] = useState("");
  const [meetingSeconds, setMeetingSeconds] = useState(0);
  const [meetingSummary, setMeetingSummary] =
    useState<MeetingSummaryResult | null>(null);
  const [meetingLoading, setMeetingLoading] = useState(false);

  // Morning Brief modal/card state
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefResult, setBriefResult] = useState<MorningBriefResult | null>(
    null
  );

  const playerRef = useRef<UltronVoicePlayer | null>(null);
  const activeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const meetingRecRef = useRef<SpeechRecognitionLike | null>(null);
  const micEnergyRafRef = useRef<number | null>(null);
  const coreStateRef = useRef<CoreState>("idle");
  const settingsRef = useRef<VoiceSettings>(settings);
  const meetingActiveRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const sendMessageRef = useRef<(text: string) => Promise<void>>(async () => {});

  useEffect(() => {
    coreStateRef.current = coreState;
  }, [coreState]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    meetingActiveRef.current = meetingActive;
  }, [meetingActive]);

  useEffect(() => {
    playerRef.current = new UltronVoicePlayer();
    const raf = requestAnimationFrame(() => {
      const storedHistory = loadChatHistory();
      if (storedHistory.length > 0) {
        setMessages(storedHistory);
      } else {
        setMessages([
          {
            id: "welcome",
            role: "assistant",
            content:
              'Systems online, Boss. Tap the core or say "Hey Ultron" when Wake Mode is armed. English ya Hinglish, I am ready.',
            createdAt: new Date().toISOString(),
          },
        ]);
      }
      const loadedSettings = loadVoiceSettings();
      setSettings(loadedSettings);
      setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    });

    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});

    return () => {
      cancelAnimationFrame(raf);
      playerRef.current?.stop();
      activeRecRef.current?.abort();
      wakeRecRef.current?.abort();
      meetingRecRef.current?.abort();
      if (micEnergyRafRef.current) cancelAnimationFrame(micEnergyRafRef.current);
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, briefResult, meetingSummary]);

  // Timer for Meeting Mode
  useEffect(() => {
    if (!meetingActive) return;
    const timer = setInterval(() => {
      setMeetingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [meetingActive]);

  const stopMicAnimation = useCallback(() => {
    if (micEnergyRafRef.current) {
      cancelAnimationFrame(micEnergyRafRef.current);
      micEnergyRafRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMicPulseAnimation = useCallback(() => {
    stopMicAnimation();
    const loop = () => {
      const t = performance.now() / 140;
      setAudioLevel(0.28 + 0.35 * Math.abs(Math.sin(t) * Math.cos(t * 0.6)));
      micEnergyRafRef.current = requestAnimationFrame(loop);
    };
    micEnergyRafRef.current = requestAnimationFrame(loop);
  }, [stopMicAnimation]);

  const stopWakeListener = useCallback(() => {
    if (wakeRecRef.current) {
      try {
        wakeRecRef.current.onend = null;
        wakeRecRef.current.abort();
      } catch {}
      wakeRecRef.current = null;
    }
  }, []);

  const speakReply = useCallback(
    async (text: string, forceSpeak = false) => {
      if (!forceSpeak && !settingsRef.current.autoSpeak) {
        setCoreState(
          settingsRef.current.wakeWordEnabled ? "wake-armed" : "idle"
        );
        return;
      }

      stopWakeListener();
      setCoreState("speaking");

      await playerRef.current?.speak(text, {
        onStart: () => {
          setCoreState("speaking");
        },
        onLevel: (lvl) => {
          setAudioLevel(lvl);
        },
        onFallbackNote: (note) => {
          setStatusNotice(note);
        },
        onEnd: () => {
          setAudioLevel(0);
          setCoreState(
            settingsRef.current.wakeWordEnabled ? "wake-armed" : "idle"
          );
        },
      });
    },
    [stopWakeListener]
  );

  const startActiveListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setStatusNotice(
        "Web Speech API not supported in this browser. Use Chrome/Edge or type below."
      );
      return;
    }

    playerRef.current?.stop();
    stopWakeListener();

    if (activeRecRef.current) {
      try {
        activeRecRef.current.abort();
      } catch {}
    }

    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = settingsRef.current.speechLang;

    let finalText = "";
    let interimText = "";

    playTone("mic-on");
    setCoreState("listening");
    setLiveTranscript("");
    startMicPulseAnimation();

    rec.onresult = (event) => {
      let fin = "";
      let inter = "";
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          fin += res[0].transcript + " ";
        } else {
          inter += res[0].transcript;
        }
      }
      if (fin.trim()) finalText = fin.trim();
      interimText = inter.trim();
      setLiveTranscript((finalText || interimText).trim());
    };

    rec.onerror = (event) => {
      stopMicAnimation();
      if (event.error !== "no-speech" && event.error !== "aborted") {
        setStatusNotice(`Mic error: ${event.error}`);
      }
      setCoreState(
        settingsRef.current.wakeWordEnabled ? "wake-armed" : "idle"
      );
    };

    rec.onend = () => {
      stopMicAnimation();
      activeRecRef.current = null;
      const captured = (finalText || interimText).trim();
      setLiveTranscript("");
      if (captured) {
        playTone("mic-off");
        void sendMessageRef.current(captured);
      } else {
        setCoreState(
          settingsRef.current.wakeWordEnabled ? "wake-armed" : "idle"
        );
      }
    };

    activeRecRef.current = rec;
    try {
      rec.start();
    } catch {
      stopMicAnimation();
      setCoreState(
        settingsRef.current.wakeWordEnabled ? "wake-armed" : "idle"
      );
    }
  }, [stopWakeListener, startMicPulseAnimation, stopMicAnimation]);

  // Passive "Hey Ultron" Wake Word Loop
  useEffect(() => {
    if (
      !settings.wakeWordEnabled ||
      coreState === "listening" ||
      coreState === "thinking" ||
      coreState === "speaking" ||
      coreState === "meeting"
    ) {
      stopWakeListener();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    let cancelled = false;

    const startPassive = () => {
      if (cancelled || !settingsRef.current.wakeWordEnabled) return;
      if (
        coreStateRef.current === "listening" ||
        coreStateRef.current === "thinking" ||
        coreStateRef.current === "speaking" ||
        coreStateRef.current === "meeting"
      ) {
        return;
      }

      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = settingsRef.current.speechLang;

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0].transcript;
          const wake = extractWakeCommand(text);
          if (wake.triggered) {
            playTone("wake");
            stopWakeListener();
            if (wake.command && event.results[i].isFinal && wake.command.length > 2) {
              void sendMessageRef.current(wake.command);
            } else {
              startActiveListening();
            }
            return;
          }
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setStatusNotice("Microphone permission denied for Wake Mode.");
          const updated = { ...settingsRef.current, wakeWordEnabled: false };
          setSettings(updated);
          saveVoiceSettings(updated);
          setCoreState("idle");
        }
      };

      rec.onend = () => {
        wakeRecRef.current = null;
        if (
          !cancelled &&
          settingsRef.current.wakeWordEnabled &&
          coreStateRef.current === "wake-armed"
        ) {
          setTimeout(startPassive, 350);
        }
      };

      wakeRecRef.current = rec;
      try {
        setCoreState("wake-armed");
        rec.start();
      } catch {
        // Ignore rapid restart conflicts
      }
    };

    startPassive();

    return () => {
      cancelled = true;
      stopWakeListener();
    };
  }, [
    settings.wakeWordEnabled,
    settings.speechLang,
    coreState,
    startActiveListening,
    stopWakeListener,
  ]);

  const sendMessage = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      stopWakeListener();
      playerRef.current?.stop();

      const userMsg: ChatMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content: clean,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => {
        const next = [...prev, userMsg];
        saveChatHistory(next);
        return next;
      });
      setInputText("");
      setCoreState("thinking");
      setStatusNotice(null);

      try {
        const relevantMemories = getRelevantMemories(clean, 18);
        const timeZone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: clean,
            history: messages
              .slice(-8)
              .filter((m) => m.role === "user" || m.role === "assistant")
              .map((m) => ({ role: m.role, content: m.content })),
            memories: relevantMemories,
            timeZone,
            localNow: new Date().toISOString(),
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          error?: string;
          extractedMemories?: Array<{
            content: string;
            category: MemoryCategory;
            importance: number;
          }>;
          citations?: Array<{ title: string; url: string }>;
          action?: ChatMessage["action"];
        };

        if (!res.ok || !data.reply) {
          throw new Error(data.error || "ULTRON core returned an error.");
        }

        let savedLabels: string[] = [];
        if (
          Array.isArray(data.extractedMemories) &&
          data.extractedMemories.length > 0
        ) {
          const merged = addOrMergeMemories(
            data.extractedMemories.map((m) => ({ ...m, source: "auto" }))
          );
          savedLabels = merged.added.map((m) => m.content);
        }

        const aiMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: data.reply,
          createdAt: new Date().toISOString(),
          memoriesSaved: savedLabels,
          citations: data.citations,
          action: data.action,
        };

        setMessages((prev) => {
          const next = [...prev, aiMsg];
          saveChatHistory(next);
          return next;
        });

        await speakReply(data.reply);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to reach ULTRON brain.";
        const errMsg: ChatMessage = {
          id: `e_${Date.now()}`,
          role: "assistant",
          content: `System fault, Boss: ${msg}`,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => {
          const next = [...prev, errMsg];
          saveChatHistory(next);
          return next;
        });
        setCoreState(
          settingsRef.current.wakeWordEnabled ? "wake-armed" : "idle"
        );
      }
    },
    [messages, speakReply, stopWakeListener]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const handleMicButton = () => {
    if (coreState === "listening") {
      activeRecRef.current?.stop();
      return;
    }
    if (coreState === "speaking") {
      playerRef.current?.stop();
      setAudioLevel(0);
      setCoreState(settings.wakeWordEnabled ? "wake-armed" : "idle");
      return;
    }
    startActiveListening();
  };

  const toggleWakeMode = () => {
    const next = { ...settings, wakeWordEnabled: !settings.wakeWordEnabled };
    setSettings(next);
    saveVoiceSettings(next);
    if (!next.wakeWordEnabled) {
      stopWakeListener();
      if (coreState === "wake-armed") setCoreState("idle");
    } else {
      playTone("wake");
      setCoreState("wake-armed");
    }
  };

  const toggleAutoSpeak = () => {
    const next = { ...settings, autoSpeak: !settings.autoSpeak };
    setSettings(next);
    saveVoiceSettings(next);
    if (!next.autoSpeak) {
      playerRef.current?.stop();
      setAudioLevel(0);
    }
  };

  const handleLangChange = (speechLang: VoiceSettings["speechLang"]) => {
    const next = { ...settings, speechLang };
    setSettings(next);
    saveVoiceSettings(next);
  };

  // --- Meeting Mode Handlers ---
  const startMeetingMode = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMeetingOpen(true);
      setStatusNotice(
        "Live Speech Recognition unsupported here — paste meeting transcript manually below."
      );
      return;
    }

    playerRef.current?.stop();
    stopWakeListener();
    activeRecRef.current?.abort();

    setMeetingOpen(true);
    setMeetingSummary(null);
    setMeetingTranscript("");
    setMeetingInterim("");
    setMeetingSeconds(0);
    setMeetingActive(true);
    setCoreState("meeting");
    playTone("mic-on");

    const spawnMeetingRec = () => {
      if (!meetingActiveRef.current) return;
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = settingsRef.current.speechLang;

      rec.onresult = (event) => {
        let finalized = "";
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const r = event.results[i];
          if (r.isFinal) {
            finalized += r[0].transcript.trim() + " ";
          } else {
            interim += r[0].transcript;
          }
        }
        if (finalized) {
          setMeetingTranscript((prev) =>
            prev ? `${prev}\n${finalized.trim()}` : finalized.trim()
          );
        }
        setMeetingInterim(interim);
      };

      rec.onend = () => {
        if (meetingActiveRef.current) {
          setTimeout(spawnMeetingRec, 250);
        }
      };

      rec.onerror = (e) => {
        if (e.error === "not-allowed") {
          setMeetingActive(false);
          setStatusNotice("Mic permission blocked for Meeting Mode.");
        }
      };

      meetingRecRef.current = rec;
      try {
        rec.start();
      } catch {}
    };

    meetingActiveRef.current = true;
    spawnMeetingRec();
  };

  const stopAndSummarizeMeeting = async () => {
    setMeetingActive(false);
    meetingActiveRef.current = false;
    if (meetingRecRef.current) {
      try {
        meetingRecRef.current.onend = null;
        meetingRecRef.current.stop();
      } catch {}
      meetingRecRef.current = null;
    }

    const fullText = `${meetingTranscript} ${meetingInterim}`.trim();
    setMeetingInterim("");

    if (!fullText) {
      setCoreState(settings.wakeWordEnabled ? "wake-armed" : "idle");
      return;
    }

    setMeetingLoading(true);
    setCoreState("thinking");

    try {
      const res = await fetch("/api/meeting/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: fullText,
          durationSeconds: meetingSeconds,
          localNow: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as MeetingSummaryResult & {
        error?: string;
      };
      if (!res.ok || data.error) {
        throw new Error(data.error || "Failed to summarize meeting.");
      }

      setMeetingSummary(data);

      // Save meeting summary + extracted facts to ULTRON Memory
      const memoriesToSave = [
        {
          content: `Meeting "${data.title}": ${data.summary}${
            data.actionItems.length > 0
              ? ` | Action items: ${data.actionItems
                  .map((a) => `${a.task} (${a.owner})`)
                  .join("; ")}`
              : ""
          }`,
          category: "meeting" as MemoryCategory,
          importance: 5,
          source: "meeting" as const,
        },
        ...data.memoryFacts.map((f) => ({
          ...f,
          source: "meeting" as const,
        })),
      ];
      addOrMergeMemories(memoriesToSave);

      const sysMsg: ChatMessage = {
        id: `m_${Date.now()}`,
        role: "assistant",
        content: `Meeting "${data.title}" summarized & archived to Memory, Boss. ${data.spokenWrapUp}`,
        createdAt: new Date().toISOString(),
        memoriesSaved: memoriesToSave.map((m) => m.content),
      };
      setMessages((prev) => {
        const next = [...prev, sysMsg];
        saveChatHistory(next);
        return next;
      });

      await speakReply(data.spokenWrapUp);
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : "Meeting summary failed."
      );
      setCoreState(settings.wakeWordEnabled ? "wake-armed" : "idle");
    } finally {
      setMeetingLoading(false);
    }
  };

  // --- Morning Brief Handler ---
  const triggerMorningBrief = async () => {
    setBriefLoading(true);
    setCoreState("thinking");
    setStatusNotice(null);

    try {
      const watchlist = loadWatchlist();
      const memories = getRelevantMemories("goals watchlist schedule", 10);
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

      const res = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          watchlist,
          memories,
          timeZone,
          localNow: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as MorningBriefResult & {
        error?: string;
      };
      if (!res.ok || data.error) {
        throw new Error(data.error || "Morning Brief failed.");
      }

      setBriefResult(data);
      playTone("confirm");
      await speakReply(data.spokenBrief);
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : "Failed to load Morning Brief."
      );
      setCoreState(settings.wakeWordEnabled ? "wake-armed" : "idle");
    } finally {
      setBriefLoading(false);
    }
  };

  // --- Approve pending calendar action from chat ---
  const approvePendingCalendar = async (msgId: string, payload: Record<string, unknown>) => {
    try {
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const res = await fetch("/api/google/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: payload.summary,
          startIso: payload.startIso,
          endIso: payload.endIso,
          description: payload.description,
          timeZone,
        }),
      });
      const json = (await res.json()) as {
        event?: Record<string, unknown>;
        error?: string;
        needsScopeUpgrade?: boolean;
      };

      if (res.status === 401 || res.status === 403 || json.needsScopeUpgrade) {
        setStatusNotice(
          "Google Calendar write authorization required. Use the link on the card below."
        );
        return;
      }
      if (!res.ok) {
        throw new Error(json.error || "Could not create event.");
      }

      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === msgId && m.action
            ? {
                ...m,
                action: {
                  ...m.action,
                  status: "approved" as const,
                  payload: json.event || m.action.payload,
                },
              }
            : m
        );
        saveChatHistory(next);
        return next;
      });
      playTone("confirm");
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : "Calendar approval failed."
      );
    }
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pb-8 pt-3">
      {/* Env warning banner if keys missing */}
      {health && !health.geminiConfigured && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#ff3046]/50 bg-[#ff3046]/10 px-3.5 py-2 text-xs text-red-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff3046]" />
          <span>
            <strong className="font-semibold">GEMINI_API_KEY</strong> is missing in{" "}
            <code className="text-cyan-300">.env.local</code>. Add your API keys and restart the server to wake ULTRON&apos;s brain.
          </span>
        </div>
      )}

      {/* Centre Core Stage */}
      <section className="relative flex flex-col items-center justify-center rounded-3xl border border-white/10 bg-gradient-to-b from-[#0b0b12]/90 via-[#050508]/95 to-black/95 px-4 py-5 shadow-[0_0_60px_rgba(255,48,70,0.08)]">
        {/* Top Utility Strip */}
        <div className="flex w-full flex-wrap items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleWakeMode}
              disabled={!speechSupported}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-mono tracking-wider transition cursor-pointer ${
                settings.wakeWordEnabled
                  ? "border-cyan-400/60 bg-cyan-400/15 text-cyan-200 shadow-[0_0_15px_rgba(0,229,255,0.25)]"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:border-cyan-400/30 hover:text-zinc-200"
              }`}
            >
              <Radio className="h-3 w-3" />
              <span>HEY ULTRON: {settings.wakeWordEnabled ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              onClick={toggleAutoSpeak}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-mono transition cursor-pointer ${
                settings.autoSpeak
                  ? "border-[#ff3046]/50 bg-[#ff3046]/10 text-red-200"
                  : "border-white/10 bg-white/5 text-zinc-400"
              }`}
            >
              {settings.autoSpeak ? (
                <Volume2 className="h-3 w-3 text-[#ff3046]" />
              ) : (
                <VolumeX className="h-3 w-3" />
              )}
              <span className="hidden sm:inline">
                {settings.autoSpeak ? "VOICE ON" : "MUTED"}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Speech language"
              value={settings.speechLang}
              onChange={(e) =>
                handleLangChange(e.target.value as VoiceSettings["speechLang"])
              }
              className="rounded-full border border-white/10 bg-[#0c0c14] px-2.5 py-1 text-[11px] font-mono text-zinc-300 focus:border-cyan-400/50 focus:outline-none"
            >
              <option value="en-IN">EN + Hinglish (IN)</option>
              <option value="en-US">English (US)</option>
              <option value="hi-IN">Hindi (IN)</option>
            </select>
          </div>
        </div>

        {/* Animated Glowing Red Core */}
        <UltronCore
          state={coreState}
          audioLevel={audioLevel}
          onClick={handleMicButton}
        />

        {/* Live Interim Speech Preview */}
        {liveTranscript && (
          <div className="mt-2 max-w-md rounded-full border border-cyan-400/30 bg-cyan-400/10 px-4 py-1 text-center text-xs text-cyan-200">
            &ldquo;{liveTranscript}&rdquo;
          </div>
        )}

        {/* Big Mic Button + Quick Action Modes */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={startMeetingMode}
            className={`flex items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-semibold tracking-wide transition cursor-pointer ${
              meetingActive
                ? "border-[#ff3046] bg-[#ff3046]/25 text-white shadow-[0_0_20px_rgba(255,48,70,0.45)]"
                : "border-white/15 bg-white/5 text-zinc-200 hover:border-cyan-400/40 hover:text-cyan-200"
            }`}
          >
            <Waves className="h-4 w-4 text-[#ff3046]" />
            <span>Meeting Mode</span>
          </button>

          {/* Primary Big Mic Button */}
          <button
            type="button"
            onClick={handleMicButton}
            aria-label={
              coreState === "listening" ? "Stop listening" : "Talk to ULTRON"
            }
            className={`relative flex h-16 w-16 items-center justify-center rounded-full border-2 transition-all cursor-pointer ${
              coreState === "listening"
                ? "border-cyan-300 bg-[#ff3046] text-white scale-110 shadow-[0_0_35px_rgba(255,48,70,0.85)]"
                : coreState === "speaking"
                ? "border-[#ff3046] bg-black text-[#ff3046] shadow-[0_0_25px_rgba(255,48,70,0.5)]"
                : "border-[#ff3046]/70 bg-gradient-to-br from-[#ff3046] to-[#990d1f] text-white hover:scale-105 shadow-[0_0_26px_rgba(255,48,70,0.55)]"
            }`}
          >
            {coreState === "listening" ? (
              <Square className="h-6 w-6 fill-current" />
            ) : coreState === "speaking" ? (
              <MicOff className="h-6 w-6" />
            ) : (
              <Mic className="h-7 w-7" />
            )}
          </button>

          <button
            type="button"
            onClick={triggerMorningBrief}
            disabled={briefLoading}
            className="flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-4 py-2.5 text-xs font-semibold tracking-wide text-cyan-200 hover:bg-cyan-400/20 transition cursor-pointer disabled:opacity-50"
          >
            {briefLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
            ) : (
              <Sun className="h-4 w-4 text-cyan-300" />
            )}
            <span>Morning Brief</span>
          </button>
        </div>

        {statusNotice && (
          <p className="mt-2.5 text-center text-[11px] font-mono text-amber-300/90">
            {statusNotice}
          </p>
        )}
      </section>

      {/* Meeting Mode Active Drawer */}
      {meetingOpen && (
        <section className="mt-4 rounded-2xl border border-[#ff3046]/45 bg-[#0b070c]/95 p-4 shadow-[0_0_30px_rgba(255,48,70,0.15)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  meetingActive
                    ? "bg-[#ff3046] animate-ping"
                    : "bg-cyan-400"
                }`}
              />
              <h2 className="font-mono text-xs font-bold tracking-widest text-white uppercase">
                Meeting Mode {meetingActive ? `• ${formatDuration(meetingSeconds)}` : "• Ready"}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {meetingActive ? (
                <button
                  type="button"
                  onClick={stopAndSummarizeMeeting}
                  disabled={meetingLoading}
                  className="rounded-full bg-[#ff3046] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#ff465b] transition cursor-pointer"
                >
                  Stop &amp; Summarize to Memory
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={stopAndSummarizeMeeting}
                    disabled={meetingLoading || !meetingTranscript.trim()}
                    className="rounded-full border border-cyan-400/40 bg-cyan-400/15 px-3 py-1 text-xs font-semibold text-cyan-200 hover:bg-cyan-400/25 disabled:opacity-40 cursor-pointer"
                  >
                    {meetingLoading ? "Summarizing..." : "Summarize Transcript"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMeetingOpen(false)}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </>
              )}
            </div>
          </div>

          <textarea
            value={
              meetingInterim
                ? `${meetingTranscript}\n${meetingInterim}`.trim()
                : meetingTranscript
            }
            onChange={(e) => setMeetingTranscript(e.target.value)}
            placeholder="Listening to speaker call... You can also paste or edit meeting notes here."
            rows={4}
            className="mt-3 w-full rounded-xl border border-white/10 bg-black/70 p-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-[#ff3046]/50 focus:outline-none"
          />

          {meetingSummary && (
            <div className="mt-3 space-y-2 rounded-xl border border-cyan-400/25 bg-black/60 p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cyan-300">
                  {meetingSummary.title}
                </span>
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                  Saved to Memory
                </span>
              </div>
              <p className="text-zinc-300 leading-relaxed">
                {meetingSummary.summary}
              </p>
              {meetingSummary.actionItems.length > 0 && (
                <div>
                  <div className="font-mono text-[10px] tracking-wider text-[#ff3046] uppercase mb-1">
                    Action Items
                  </div>
                  <ul className="space-y-1 text-zinc-300">
                    {meetingSummary.actionItems.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-cyan-400 mt-0.5" />
                        <span>
                          {item.task}{" "}
                          <span className="text-zinc-500">
                            — {item.owner}
                            {item.due ? ` (${item.due})` : ""}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* One-Tap Morning Brief Card */}
      {briefResult && (
        <section className="mt-4 rounded-2xl border border-cyan-400/35 bg-[#070b12]/95 p-4 shadow-[0_0_30px_rgba(0,229,255,0.12)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <Sun className="h-4 w-4 text-cyan-300" />
              <h2 className="font-mono text-xs font-bold tracking-widest text-cyan-200 uppercase">
                Pre-Market Morning Brief
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-medium text-amber-200">
                {briefResult.disclaimer}
              </span>
              <button
                type="button"
                onClick={() => speakReply(briefResult.spokenBrief, true)}
                className="rounded-full border border-white/15 px-2.5 py-0.5 text-[11px] text-zinc-300 hover:border-cyan-400/40 cursor-pointer"
              >
                Speak
              </button>
              <button
                type="button"
                onClick={() => setBriefResult(null)}
                className="text-xs text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 text-xs">
            <div className="rounded-xl border border-white/10 bg-black/50 p-3">
              <div className="font-mono text-[10px] text-[#ff3046] uppercase mb-1">
                Today&apos;s Calendar
              </div>
              <p className="whitespace-pre-line text-zinc-300">
                {briefResult.calendarSummary}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/50 p-3">
              <div className="font-mono text-[10px] text-[#ff3046] uppercase mb-1">
                YouTube Pulse
              </div>
              <p className="text-zinc-300">{briefResult.youtubeSummary}</p>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-white/10 bg-black/50 p-3 text-xs">
            <div className="font-mono text-[10px] text-cyan-300 uppercase mb-1">
              Watchlist Market Brief ({briefResult.watchlist.join(", ")})
            </div>
            <p className="whitespace-pre-line text-zinc-200 leading-relaxed">
              {briefResult.marketBrief}
            </p>
            {briefResult.citations.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {briefResult.citations.slice(0, 5).map((c, i) => (
                  <a
                    key={i}
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/25 bg-cyan-400/5 px-2 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-400/15"
                  >
                    <span>{c.title}</span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Text Command Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(inputText);
        }}
        className="mt-4 flex items-center gap-2 rounded-2xl border border-white/12 bg-[#0a0a10]/90 p-2 focus-within:border-[#ff3046]/60 transition"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder='Command ULTRON... (e.g. "meeting kal 4 baje set karo" or "What is on my schedule?")'
          className="flex-1 bg-transparent px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || coreState === "thinking"}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff3046] text-white hover:bg-[#ff465b] disabled:opacity-40 transition cursor-pointer"
          aria-label="Send message"
        >
          {coreState === "thinking" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>

      {/* Chat History Below */}
      <section className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1 max-h-[420px]">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.role === "user" ? "items-end" : "items-start"
            }`}
          >
            <div
              className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                msg.role === "user"
                  ? "border border-cyan-400/30 bg-cyan-400/10 text-cyan-50"
                  : "border border-[#ff3046]/25 bg-[#0c0c14]/95 text-zinc-100 shadow-[0_0_24px_rgba(255,48,70,0.06)]"
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-3">
                <span
                  className={`font-mono text-[10px] tracking-widest uppercase ${
                    msg.role === "user" ? "text-cyan-300" : "text-[#ff3046]"
                  }`}
                >
                  {msg.role === "user" ? "BOSS" : "ULTRON"}
                </span>
                {msg.role === "assistant" && (
                  <button
                    type="button"
                    onClick={() => void speakReply(msg.content, true)}
                    className="text-zinc-500 hover:text-cyan-300 transition cursor-pointer"
                    title="Replay audio"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <p className="whitespace-pre-line">{msg.content}</p>

              {/* Auto-saved Memory Chips */}
              {msg.memoriesSaved && msg.memoriesSaved.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {msg.memoriesSaved.map((mem, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 rounded-full border border-[#ff3046]/35 bg-[#ff3046]/10 px-2 py-0.5 text-[10px] text-red-200"
                    >
                      <Sparkles className="h-2.5 w-2.5 text-[#ff3046]" />
                      <span>Remembered: {mem}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Google Search Grounding Citations */}
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {msg.citations.slice(0, 4).map((c, idx) => (
                    <a
                      key={idx}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-2 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-400/20"
                    >
                      <span>{c.title}</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ))}
                </div>
              )}

              {/* Calendar Action Card */}
              {msg.action && msg.action.type === "calendar_create" && (
                <div className="mt-2.5 rounded-xl border border-white/10 bg-black/50 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-cyan-200">
                      <CalendarPlus className="h-3.5 w-3.5 text-[#ff3046]" />
                      <span>{String(msg.action.payload.summary || "Calendar Event")}</span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-mono uppercase ${
                        msg.action.status === "approved"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-200"
                      }`}
                    >
                      {msg.action.status === "approved" ? "Scheduled" : "Needs Approval"}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">
                    {String(msg.action.payload.startIso || msg.action.payload.start || "")}
                  </div>
                  {msg.action.status === "pending" &&
                    (msg.action.payload.requiresConnect ||
                    msg.action.payload.requiresScopeUpgrade ? (
                      <a
                        href="/api/auth/google?mode=write&returnTo=/"
                        className="mt-2 inline-block rounded-full bg-[#ff3046] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#ff465b]"
                      >
                        {msg.action.payload.requiresConnect
                          ? "Connect Google & Authorize"
                          : "Grant Calendar Write Access"}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          void approvePendingCalendar(msg.id, msg.action!.payload)
                        }
                        className="mt-2 rounded-full bg-[#ff3046] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#ff465b] cursor-pointer"
                      >
                        Confirm Event
                      </button>
                    ))}
                  {msg.action.status === "approved" &&
                    typeof msg.action.payload.htmlLink === "string" && (
                      <a
                        href={msg.action.payload.htmlLink}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-cyan-300 hover:underline"
                      >
                        Open in Google Calendar
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={chatEndRef} />
      </section>
    </div>
  );
}
