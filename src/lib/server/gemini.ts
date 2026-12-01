import { GoogleGenAI } from "@google/genai";

export const DEFAULT_GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";

export const FALLBACK_GEMINI_MODEL = "gemini-3.5-flash-lite";

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.toLowerCase().includes("high demand") ||
    msg.toLowerCase().includes("unavailable")
  );
}

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add it to .env.local or Vercel Environment Variables."
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

export interface GroundedTextResult {
  text: string;
  interactionId?: string;
  citations: Array<{ title: string; url: string }>;
  searchQueries: string[];
}

interface AnnotationItem {
  type?: string;
  url?: string;
  title?: string;
}

interface StepContentItem {
  type?: string;
  text?: string;
  annotations?: AnnotationItem[];
}

interface InteractionStep {
  type?: string;
  content?: StepContentItem[];
  arguments?: { queries?: string[] };
}

export function extractGroundingFromSteps(
  steps: unknown[] | undefined
): {
  citations: Array<{ title: string; url: string }>;
  searchQueries: string[];
} {
  const citationsMap = new Map<string, { title: string; url: string }>();
  const searchQueries: string[] = [];

  if (!Array.isArray(steps)) {
    return { citations: [], searchQueries };
  }

  for (const rawStep of steps) {
    const step = rawStep as InteractionStep;
    if (
      step?.type === "google_search_call" &&
      Array.isArray(step.arguments?.queries)
    ) {
      for (const q of step.arguments.queries) {
        if (typeof q === "string" && !searchQueries.includes(q)) {
          searchQueries.push(q);
        }
      }
    }
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann.url && !citationsMap.has(ann.url)) {
              citationsMap.set(ann.url, {
                title: ann.title || ann.url,
                url: ann.url,
              });
            }
          }
        }
      }
    }
  }

  return {
    citations: Array.from(citationsMap.values()),
    searchQueries,
  };
}

export async function generateGroundedText(params: {
  input: string;
  systemInstruction: string;
  useGoogleSearch?: boolean;
  previousInteractionId?: string;
}): Promise<GroundedTextResult> {
  const client = getGeminiClient();
  const modelsToTry =
    DEFAULT_GEMINI_MODEL === FALLBACK_GEMINI_MODEL
      ? [DEFAULT_GEMINI_MODEL]
      : [DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

  let lastErr: unknown;
  for (const model of modelsToTry) {
    try {
      const interaction = await client.interactions.create({
        model,
        system_instruction: params.systemInstruction,
        input: params.input,
        ...(params.previousInteractionId
          ? { previous_interaction_id: params.previousInteractionId }
          : {}),
        ...(params.useGoogleSearch ? { tools: [{ type: "google_search" }] } : {}),
      });

      const { citations, searchQueries } = extractGroundingFromSteps(
        interaction.steps as unknown[] | undefined
      );

      return {
        text: interaction.output_text || "",
        interactionId: interaction.id,
        citations,
        searchQueries,
      };
    } catch (err) {
      lastErr = err;
      if (!isRetryableModelError(err)) throw err;
    }
  }
  throw lastErr;
}

export async function generateStructuredJson<T>(params: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
}): Promise<T> {
  const client = getGeminiClient();
  const modelsToTry =
    DEFAULT_GEMINI_MODEL === FALLBACK_GEMINI_MODEL
      ? [DEFAULT_GEMINI_MODEL]
      : [DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

  let lastErr: unknown;
  for (const model of modelsToTry) {
    try {
      const interaction = await client.interactions.create({
        model,
        system_instruction: params.systemInstruction,
        input: params.input,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: params.schema,
        },
      });

      const raw = interaction.output_text || "{}";
      return JSON.parse(raw) as T;
    } catch (err) {
      lastErr = err;
      if (!isRetryableModelError(err)) throw err;
    }
  }
  throw lastErr;
}
