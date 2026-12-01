"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Brain,
  Check,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  addOrMergeMemories,
  deleteMemoryItem,
  loadMemories,
  saveMemories,
  updateMemoryItem,
} from "@/lib/client/storage";
import type { MemoryCategory, MemoryItem } from "@/types/ultron";

const CATEGORIES: Array<{ id: MemoryCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "name", label: "Identity" },
  { id: "goals", label: "Goals" },
  { id: "preferences", label: "Preferences" },
  { id: "people", label: "People" },
  { id: "tasks", label: "Tasks" },
  { id: "meeting", label: "Meetings" },
  { id: "general", label: "General" },
];

export default function MemoryPage() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [filterCat, setFilterCat] = useState<MemoryCategory | "all">("all");
  const [query, setQuery] = useState("");

  // Add new memory form
  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState<MemoryCategory>("general");
  const [newImportance, setNewImportance] = useState(4);

  // Edit inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editCategory, setEditCategory] = useState<MemoryCategory>("general");

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setMemories(loadMemories());
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const filtered = useMemo(() => {
    return memories.filter((m) => {
      if (filterCat !== "all" && m.category !== filterCat) return false;
      if (query.trim()) {
        return m.content.toLowerCase().includes(query.toLowerCase());
      }
      return true;
    });
  }, [memories, filterCat, query]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    const res = addOrMergeMemories([
      {
        content: newContent.trim(),
        category: newCategory,
        importance: newImportance,
        source: "manual",
      },
    ]);
    setMemories(res.all);
    setNewContent("");
  };

  const startEdit = (m: MemoryItem) => {
    setEditingId(m.id);
    setEditContent(m.content);
    setEditCategory(m.category);
  };

  const saveEdit = (id: string) => {
    if (!editContent.trim()) return;
    const updated = updateMemoryItem(id, {
      content: editContent.trim(),
      category: editCategory,
    });
    setMemories(updated);
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    setMemories(deleteMemoryItem(id));
  };

  const handleClearAll = () => {
    if (
      typeof window !== "undefined" &&
      window.confirm("Erase all ULTRON memories? This cannot be undone.")
    ) {
      saveMemories([]);
      setMemories([]);
    }
  };

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-[#ff3046]" />
            <h1 className="font-mono text-lg font-bold tracking-widest text-white uppercase">
              ULTRON Memory Vault
            </h1>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Automatically distilled from chats &amp; Meeting Mode. Relevant facts are sent with every request.
          </p>
        </div>

        {memories.length > 0 && (
          <button
            type="button"
            onClick={handleClearAll}
            className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-400 hover:border-[#ff3046]/50 hover:text-red-300 transition cursor-pointer"
          >
            Purge Vault ({memories.length})
          </button>
        )}
      </div>

      {/* Add Memory Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-4 space-y-3"
      >
        <div className="font-mono text-[11px] tracking-widest text-cyan-300 uppercase">
          Inject Fact Manually
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder='e.g. "My name is Shohom, my goal is 100K YouTube subscribers by Q4"'
            className="flex-1 rounded-xl border border-white/10 bg-black/60 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-[#ff3046]/60 focus:outline-none"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            className="rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs font-mono text-zinc-200 focus:outline-none"
          >
            {CATEGORIES.filter((c) => c.id !== "all").map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Importance"
            value={newImportance}
            onChange={(e) => setNewImportance(Number(e.target.value))}
            className="rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-xs font-mono text-zinc-200 focus:outline-none"
          >
            <option value={5}>Priority 5</option>
            <option value={4}>Priority 4</option>
            <option value={3}>Priority 3</option>
            <option value={2}>Priority 2</option>
          </select>
          <button
            type="submit"
            disabled={!newContent.trim()}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white hover:bg-[#ff465b] disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Save</span>
          </button>
        </div>
      </form>

      {/* Search & Category Pills */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search memories..."
            className="w-full rounded-xl border border-white/10 bg-[#0a0a12]/80 pl-10 pr-4 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-cyan-400/50 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilterCat(cat.id)}
              className={`rounded-full px-3 py-1 text-xs font-mono transition cursor-pointer ${
                filterCat === cat.id
                  ? "border border-[#ff3046]/60 bg-[#ff3046]/20 text-white"
                  : "border border-white/10 bg-white/5 text-zinc-400 hover:text-cyan-300"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Memory Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-black/40 p-10 text-center text-sm text-zinc-500">
          No memories stored yet. Talk to ULTRON or add facts above — they will persist automatically.
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-4 hover:border-cyan-400/30 transition"
            >
              {editingId === m.id ? (
                <div className="space-y-2">
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    rows={2}
                    className="w-full rounded-xl border border-cyan-400/40 bg-black/70 p-2.5 text-sm text-zinc-100 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={editCategory}
                      onChange={(e) =>
                        setEditCategory(e.target.value as MemoryCategory)
                      }
                      className="rounded-lg border border-white/10 bg-black/70 px-2.5 py-1 text-xs font-mono text-zinc-200"
                    >
                      {CATEGORIES.filter((c) => c.id !== "all").map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => saveEdit(m.id)}
                        className="flex items-center gap-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 px-3 py-1 text-xs text-cyan-200 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="flex items-center gap-1 rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[#ff3046]/40 bg-[#ff3046]/10 px-2 py-0.5 font-mono text-[10px] uppercase text-red-200">
                        {m.category}
                      </span>
                      <span className="rounded-full border border-cyan-400/25 bg-cyan-400/5 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                        {m.source}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {new Date(m.updatedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-100 leading-relaxed">
                      {m.content}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(m)}
                      aria-label="Edit memory"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 hover:text-cyan-300 cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      aria-label="Delete memory"
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-[#ff3046]/15 hover:text-[#ff3046] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
