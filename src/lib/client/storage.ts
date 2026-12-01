import type {
  ChatMessage,
  MemoryCategory,
  MemoryItem,
} from "@/types/ultron";

const MEMORIES_KEY = "ultron_memories_v1";
const CHAT_KEY = "ultron_chat_history_v1";
const WATCHLIST_KEY = "ultron_watchlist_v1";
const SETTINGS_KEY = "ultron_voice_settings_v1";

export interface VoiceSettings {
  speechLang: "en-IN" | "en-US" | "hi-IN";
  wakeWordEnabled: boolean;
  autoSpeak: boolean;
}

export const DEFAULT_WATCHLIST = [
  "NIFTY 50",
  "RELIANCE.NS",
  "TCS.NS",
  "NVDA",
  "AAPL",
];

export const DEFAULT_SETTINGS: VoiceSettings = {
  speechLang: "en-IN",
  wakeWordEnabled: false,
  autoSpeak: true,
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadMemories(): MemoryItem[] {
  if (typeof window === "undefined") return [];
  return safeParse<MemoryItem[]>(localStorage.getItem(MEMORIES_KEY), []);
}

export function saveMemories(memories: MemoryItem[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(MEMORIES_KEY, JSON.stringify(memories));
}

export function addOrMergeMemories(
  incoming: Array<{
    content: string;
    category: MemoryCategory;
    importance: number;
    source?: "auto" | "manual" | "meeting";
  }>
): { all: MemoryItem[]; added: MemoryItem[] } {
  const existing = loadMemories();
  const added: MemoryItem[] = [];
  const now = new Date().toISOString();

  for (const item of incoming) {
    const clean = item.content.trim();
    if (!clean) continue;

    // Deduplicate against existing memories via normalized substring / token overlap
    const normNew = clean.toLowerCase().replace(/[^a-z0-9\s]/g, "");
    const duplicate = existing.some((m) => {
      const normOld = m.content.toLowerCase().replace(/[^a-z0-9\s]/g, "");
      return (
        normOld === normNew ||
        normOld.includes(normNew) ||
        normNew.includes(normOld)
      );
    });

    if (!duplicate) {
      const created: MemoryItem = {
        id:
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        content: clean,
        category: item.category || "general",
        source: item.source || "auto",
        importance: Math.min(5, Math.max(1, item.importance || 3)),
        createdAt: now,
        updatedAt: now,
      };
      existing.unshift(created);
      added.push(created);
    }
  }

  saveMemories(existing);
  return { all: existing, added };
}

export function updateMemoryItem(
  id: string,
  patch: Partial<Pick<MemoryItem, "content" | "category" | "importance">>
): MemoryItem[] {
  const list = loadMemories().map((m) =>
    m.id === id
      ? {
          ...m,
          ...patch,
          updatedAt: new Date().toISOString(),
        }
      : m
  );
  saveMemories(list);
  return list;
}

export function deleteMemoryItem(id: string): MemoryItem[] {
  const list = loadMemories().filter((m) => m.id !== id);
  saveMemories(list);
  return list;
}

export function getRelevantMemories(query: string, limit = 18): MemoryItem[] {
  const all = loadMemories();
  if (all.length <= limit) return all;

  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const scored = all.map((m) => {
    let score = m.importance * 2;
    if (m.category === "name" || m.category === "goals") score += 6;
    if (m.category === "preferences" || m.category === "tasks") score += 3;
    const lower = m.content.toLowerCase();
    for (const t of tokens) {
      if (lower.includes(t)) score += 5;
    }
    return { item: m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export function loadChatHistory(): ChatMessage[] {
  if (typeof window === "undefined") return [];
  return safeParse<ChatMessage[]>(localStorage.getItem(CHAT_KEY), []);
}

export function saveChatHistory(messages: ChatMessage[]): void {
  if (typeof window === "undefined") return;
  // Keep latest 60 messages to stay lightweight
  localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-60)));
}

export function loadWatchlist(): string[] {
  if (typeof window === "undefined") return DEFAULT_WATCHLIST;
  const parsed = safeParse<string[]>(
    localStorage.getItem(WATCHLIST_KEY),
    DEFAULT_WATCHLIST
  );
  return parsed.length > 0 ? parsed : DEFAULT_WATCHLIST;
}

export function saveWatchlist(tickers: string[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(tickers));
}

export function loadVoiceSettings(): VoiceSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...safeParse<Partial<VoiceSettings>>(
      localStorage.getItem(SETTINGS_KEY),
      {}
    ),
  };
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
