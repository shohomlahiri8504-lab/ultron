"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Brain,
  Cpu,
  Download,
  Radar,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import type { GoogleConnectionStatus } from "@/types/ultron";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [googleStatus, setGoogleStatus] =
    useState<GoogleConnectionStatus | null>(null);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    fetch("/api/auth/google/status")
      .then((r) => r.json())
      .then((d: GoogleConnectionStatus) => setGoogleStatus(d))
      .catch(() => {});

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, [pathname]);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const navItems = [
    { href: "/", label: "Core", icon: Cpu },
    { href: "/memory", label: "Memory", icon: Brain },
    { href: "/ops", label: "Ops & Brief", icon: Radar },
  ];

  return (
    <div className="relative min-h-screen bg-[#030306] text-zinc-100 flex flex-col overflow-x-hidden">
      {/* Subtle futuristic grid background */}
      <div
        className="pointer-events-none fixed inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(0,229,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,48,70,0.08) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      {/* Top HUD Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#05050a]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="relative flex h-3.5 w-3.5 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ff3046] opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#ff3046] shadow-[0_0_12px_#ff3046]" />
            </span>
            <span className="font-mono text-base sm:text-lg font-bold tracking-[0.28em] text-white group-hover:text-[#ff3046] transition-colors">
              ULTRON
            </span>
            <span className="hidden sm:inline-block rounded border border-cyan-400/30 bg-cyan-400/10 px-1.5 py-0.5 font-mono text-[10px] tracking-widest text-cyan-300">
              v3.8
            </span>
          </Link>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1 sm:gap-2">
            {navItems.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium tracking-wide transition-all ${
                    active
                      ? "border border-[#ff3046]/60 bg-[#ff3046]/15 text-white shadow-[0_0_18px_rgba(255,48,70,0.3)]"
                      : "border border-transparent text-zinc-400 hover:text-cyan-300 hover:border-cyan-400/25 hover:bg-white/5"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${
                      active ? "text-[#ff3046]" : "text-current"
                    }`}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Status + PWA Install */}
          <div className="flex items-center gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstall}
                className="flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-400/20 transition cursor-pointer"
              >
                <Download className="h-3 w-3" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <Link
              href="/ops"
              title={
                googleStatus?.connected
                  ? `Google Connected (${googleStatus.email || "Active"})`
                  : "Connect Google Account"
              }
              className={`hidden md:flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-mono transition ${
                googleStatus?.connected
                  ? "border-cyan-400/35 bg-cyan-400/10 text-cyan-300"
                  : "border-white/10 bg-white/5 text-zinc-400 hover:border-[#ff3046]/40 hover:text-zinc-200"
              }`}
            >
              {googleStatus?.connected ? (
                <>
                  <ShieldCheck className="h-3 w-3 text-cyan-400" />
                  <span>GOOGLE LINKED</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="h-3 w-3 text-[#ff3046]" />
                  <span>LINK GOOGLE</span>
                </>
              )}
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex flex-col">{children}</main>
    </div>
  );
}
