let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!sharedCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      sharedCtx = new AudioCtx();
    }
  }
  if (sharedCtx && sharedCtx.state === "suspended") {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playTone(
  type: "wake" | "mic-on" | "mic-off" | "confirm"
): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "wake") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (type === "mic-on") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.13);
    } else if (type === "mic-off") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(540, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.1);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.13);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(990, now + 0.08);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

export class UltronVoicePlayer {
  private audioEl: HTMLAudioElement | null = null;
  private rafId: number | null = null;
  private currentUrl: string | null = null;
  private abortController: AbortController | null = null;

  stop() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = "";
      this.audioEl = null;
    }
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl);
      this.currentUrl = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  async speak(
    text: string,
    options: {
      onStart?: () => void;
      onLevel?: (level: number) => void;
      onEnd?: () => void;
      onFallbackNote?: (note: string) => void;
    }
  ): Promise<void> {
    this.stop();
    const clean = text.trim();
    if (!clean) {
      options.onEnd?.();
      return;
    }

    this.abortController = new AbortController();

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean }),
        signal: this.abortController.signal,
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: string;
          unconfigured?: boolean;
        };
        if (errJson.unconfigured) {
          options.onFallbackNote?.(
            "ElevenLabs keys missing — using browser voice fallback."
          );
        } else if (res.status === 402 || errJson.error?.includes("paid_plan_required")) {
          options.onFallbackNote?.(
            "ElevenLabs library voice requires a paid plan — using browser voice fallback."
          );
        } else if (errJson.error) {
          options.onFallbackNote?.(
            "ElevenLabs unavailable — using browser voice fallback."
          );
        }
        await this.speakWithBrowserFallback(clean, options);
        return;
      }

      // Stream chunks via MediaSource when supported for ultra-fast playback start,
      // otherwise buffer streamed response and play via Web Audio analyser.
      const blob = await this.streamToBlobWithEarlyStart(res);
      if (this.abortController?.signal.aborted) return;

      const url = URL.createObjectURL(blob);
      this.currentUrl = url;
      const audio = new Audio(url);
      audio.crossOrigin = "anonymous";
      this.audioEl = audio;

      const ctx = getAudioContext();
      let analyser: AnalyserNode | null = null;
      let dataArray: Uint8Array<ArrayBuffer> | null = null;

      if (ctx) {
        try {
          const source = ctx.createMediaElementSource(audio);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          analyser.connect(ctx.destination);
          dataArray = new Uint8Array(
            new ArrayBuffer(analyser.frequencyBinCount)
          );
        } catch {
          analyser = null;
        }
      }

      const pumpLevel = () => {
        if (!this.audioEl || this.audioEl.paused || this.audioEl.ended) {
          options.onLevel?.(0);
          return;
        }
        if (analyser && dataArray) {
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
          const avg = sum / (dataArray.length * 255);
          options.onLevel?.(Math.min(1, avg * 2.4));
        } else {
          // Smooth synthetic reactive fallback if AnalyserNode couldn't bind
          const t = performance.now() / 110;
          options.onLevel?.(0.35 + 0.35 * Math.abs(Math.sin(t)));
        }
        this.rafId = requestAnimationFrame(pumpLevel);
      };

      await new Promise<void>((resolve) => {
        audio.onplay = () => {
          options.onStart?.();
          pumpLevel();
        };
        audio.onended = () => {
          options.onLevel?.(0);
          options.onEnd?.();
          resolve();
        };
        audio.onerror = () => {
          options.onLevel?.(0);
          options.onEnd?.();
          resolve();
        };
        audio.play().catch(async () => {
          await this.speakWithBrowserFallback(clean, options);
          resolve();
        });
      });
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        options.onLevel?.(0);
        options.onEnd?.();
        return;
      }
      await this.speakWithBrowserFallback(clean, options);
    }
  }

  private async streamToBlobWithEarlyStart(res: Response): Promise<Blob> {
    if (!res.body) {
      return await res.blob();
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const copy = new Uint8Array(new ArrayBuffer(value.byteLength));
        copy.set(value);
        chunks.push(copy);
      }
    }
    return new Blob(chunks, { type: "audio/mpeg" });
  }

  private speakWithBrowserFallback(
    text: string,
    options: {
      onStart?: () => void;
      onLevel?: (level: number) => void;
      onEnd?: () => void;
    }
  ): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        options.onEnd?.();
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      utter.pitch = 0.88;
      let anim: number | null = null;

      const tick = () => {
        const t = performance.now() / 95;
        options.onLevel?.(0.3 + 0.45 * Math.abs(Math.sin(t) * Math.cos(t * 0.7)));
        anim = requestAnimationFrame(tick);
      };

      utter.onstart = () => {
        options.onStart?.();
        tick();
      };
      utter.onend = () => {
        if (anim !== null) cancelAnimationFrame(anim);
        options.onLevel?.(0);
        options.onEnd?.();
        resolve();
      };
      utter.onerror = () => {
        if (anim !== null) cancelAnimationFrame(anim);
        options.onLevel?.(0);
        options.onEnd?.();
        resolve();
      };

      window.speechSynthesis.speak(utter);
    });
  }
}
