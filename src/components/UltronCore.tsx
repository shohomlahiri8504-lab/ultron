"use client";

import React from "react";
import type { CoreState } from "@/types/ultron";

interface UltronCoreProps {
  state: CoreState;
  audioLevel: number; // 0..1
  onClick?: () => void;
}

const STATE_LABELS: Record<CoreState, { label: string; sub: string }> = {
  idle: { label: "CORE ONLINE", sub: "TAP MIC OR TYPE COMMAND" },
  "wake-armed": { label: "WAKE ARMED", sub: 'SAY "HEY ULTRON"' },
  listening: { label: "LISTENING", sub: "CAPTURING VOICE STREAM" },
  thinking: { label: "SYNTHESIZING", sub: "NEURAL MATRIX ACTIVE" },
  speaking: { label: "TRANSMITTING", sub: "VOICE OUTPUT STREAM" },
  meeting: { label: "MEETING WIRE", sub: "CONTINUOUS TRANSCRIPTION" },
};

export function UltronCore({ state, audioLevel, onClick }: UltronCoreProps) {
  const isListening = state === "listening" || state === "meeting";
  const isSpeaking = state === "speaking";
  const isThinking = state === "thinking";
  const isWake = state === "wake-armed";

  const clamped = Math.max(0, Math.min(1, audioLevel));
  const coreScale = isSpeaking
    ? 1 + clamped * 0.24
    : isListening
    ? 1.07 + clamped * 0.14
    : isThinking
    ? 1.04
    : 1;

  const glowIntensity = isSpeaking
    ? 0.65 + clamped * 0.35
    : isListening
    ? 0.78
    : isThinking
    ? 0.65
    : isWake
    ? 0.45
    : 0.35;

  const info = STATE_LABELS[state];

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-2">
      {/* Ambient backdrop glow */}
      <div
        className="pointer-events-none absolute h-72 w-72 sm:h-80 sm:w-80 rounded-full blur-3xl transition-all duration-150"
        style={{
          background: isThinking
            ? "radial-gradient(circle, rgba(0,229,255,0.26) 0%, rgba(255,48,70,0.28) 45%, transparent 72%)"
            : `radial-gradient(circle, rgba(255,48,70,${glowIntensity * 0.55}) 0%, rgba(0,229,255,${isWake ? 0.18 : 0.1}) 52%, transparent 74%)`,
          transform: `scale(${coreScale})`,
        }}
      />

      {/* Interactive Core Orb */}
      <button
        type="button"
        onClick={onClick}
        aria-label="Activate ULTRON Core"
        className="group relative flex h-52 w-52 sm:h-60 sm:w-60 items-center justify-center rounded-full focus:outline-none cursor-pointer"
      >
        {/* Outer Cyan Telemetry Ring */}
        <svg
          viewBox="0 0 240 240"
          className={`absolute inset-0 h-full w-full transition-transform duration-300 ${
            isThinking
              ? "animate-[spin_3s_linear_infinite]"
              : isListening
              ? "animate-[spin_9s_linear_infinite]"
              : "animate-[spin_24s_linear_infinite]"
          }`}
        >
          <circle
            cx="120"
            cy="120"
            r="112"
            fill="none"
            stroke="rgba(0, 229, 255, 0.35)"
            strokeWidth="1.2"
            strokeDasharray="6 10 24 10"
          />
          <circle
            cx="120"
            cy="120"
            r="102"
            fill="none"
            stroke="rgba(255, 48, 70, 0.45)"
            strokeWidth="1.5"
            strokeDasharray="48 16 14 16"
          />
        </svg>

        {/* Counter-rotating Inner Reactor Ring */}
        <svg
          viewBox="0 0 240 240"
          className={`absolute inset-0 h-full w-full transition-transform duration-150 ${
            isThinking
              ? "animate-[spin_2.2s_linear_infinite_reverse]"
              : "animate-[spin_16s_linear_infinite_reverse]"
          }`}
          style={{ transform: `scale(${0.92 + (isSpeaking ? clamped * 0.1 : 0)})` }}
        >
          <circle
            cx="120"
            cy="120"
            r="84"
            fill="none"
            stroke={isThinking ? "rgba(0,229,255,0.75)" : "rgba(255,48,70,0.75)"}
            strokeWidth="2.5"
            strokeDasharray="34 12 8 12"
          />
          <circle
            cx="120"
            cy="120"
            r="72"
            fill="none"
            stroke="rgba(0,229,255,0.45)"
            strokeWidth="1.2"
            strokeDasharray="2 6"
          />
        </svg>

        {/* Listening Pulse Ripples */}
        {(isListening || isSpeaking) && (
          <>
            <span className="pointer-events-none absolute h-40 w-40 rounded-full border border-[#ff3046]/60 animate-ping" />
            <span
              className="pointer-events-none absolute h-44 w-44 rounded-full border border-cyan-400/35 animate-pulse"
            />
          </>
        )}

        {/* Central Glowing Crimson Plasma Sphere */}
        <div
          className="relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full transition-transform duration-75"
          style={{
            transform: `scale(${coreScale})`,
            background:
              "radial-gradient(circle at 38% 35%, #ff8a96 0%, #ff3046 38%, #9b081b 72%, #240006 100%)",
            boxShadow: `0 0 ${24 + clamped * 44}px rgba(255,48,70,${glowIntensity}), 0 0 ${
              48 + clamped * 60
            }px rgba(255,48,70,${glowIntensity * 0.5}), inset 0 0 22px rgba(255,200,205,0.45)`,
          }}
        >
          {/* Inner Iris Core */}
          <div className="flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full border border-white/30 bg-black/45 backdrop-blur-sm">
            {isSpeaking ? (
              <div className="flex items-center gap-1 h-7">
                {[0.55, 0.95, 1, 0.85, 0.5].map((mult, idx) => (
                  <span
                    key={idx}
                    className="w-1 rounded-full bg-gradient-to-t from-[#ff3046] to-cyan-300 transition-all duration-75"
                    style={{
                      height: `${Math.max(
                        20,
                        Math.min(100, (0.25 + clamped * 0.95) * mult * 100)
                      )}%`,
                    }}
                  />
                ))}
              </div>
            ) : (
              <div
                className={`h-5 w-5 rounded-full transition-all duration-300 ${
                  isThinking
                    ? "bg-cyan-300 shadow-[0_0_18px_#00e5ff] scale-110"
                    : isListening
                    ? "bg-[#ff3046] shadow-[0_0_22px_#ff3046] scale-125"
                    : "bg-[#ff4d61] shadow-[0_0_14px_#ff3046]"
                }`}
              />
            )}
          </div>
        </div>
      </button>

      {/* Core Telemetry Status Readout */}
      <div className="mt-1 flex flex-col items-center text-center">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              isThinking
                ? "bg-cyan-400 animate-ping"
                : isListening || isSpeaking
                ? "bg-[#ff3046] animate-pulse"
                : isWake
                ? "bg-cyan-400"
                : "bg-[#ff3046]/80"
            }`}
          />
          <span className="font-mono text-xs tracking-[0.26em] text-[#ff3046] font-semibold">
            {info.label}
          </span>
        </div>
        <span className="mt-0.5 font-mono text-[10px] tracking-[0.2em] text-cyan-300/75">
          {info.sub}
        </span>
      </div>
    </div>
  );
}
