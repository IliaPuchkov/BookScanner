import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { IExtractionResult } from "@bookscanner/shared";

export class OpenAIVisionExtractor {
  private readonly client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  async extractBookData(
    imageBuffer: Buffer,
    prompt: string,
    mimeType: "image/jpeg" | "image/png" = "image/jpeg",
  ): Promise<IExtractionResult> {
    const base64 = imageBuffer.toString("base64");

    const response = await this.client.chat.completions.create({
      model: "gpt-4.1-mini",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${base64}`,
                detail: "high",
              },
            },
          ],
        },
      ],
      response_format: { type: "json_object" },
      max_tokens: 4000,
    });

    const raw = response.choices[0]?.message?.content ?? "{}";
    return JSON.parse(raw) as IExtractionResult;
  }
}

export class YandexVisionExtractor {
  private readonly client: OpenAI;
  private readonly modelUri: string;

  constructor(apiKey: string, folderId: string) {
    this.client = new OpenAI({
      apiKey,
      baseURL: "https://llm.api.cloud.yandex.net/v1",
    });
    this.modelUri = `gpt://${folderId}/qwen2.5-vl-32b-instruct/latest`;
  }

  async extractBookData(
    imageBuffer: Buffer,
    prompt: string,
    mimeType: "image/jpeg" | "image/png" = "image/jpeg",
  ): Promise<IExtractionResult> {
    const base64 = imageBuffer.toString("base64");

    const response = await this.client.chat.completions.create({
      model: this.modelUri,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${base64}`,
              },
            },
          ],
        },
      ],
      max_tokens: 4000,
    });

    const raw = response.choices[0]?.message?.content ?? "{}";
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    return JSON.parse(cleaned) as IExtractionResult;
  }
}

// google/gemini-2.5-flash-lite until 2026-12-15, when Polza dropped it from the catalogue.
export const DEFAULT_VISION_MODEL = "qwen/qwen3.5-flash-02-23";

/** Polza's usage of one request (cost in rubles, as charged). */
export interface VisionUsage {
  promptTokens?: number;
  completionTokens?: number;
  costRub?: number;
}

export class GeminiVisionExtractor {
  private readonly client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({
      apiKey,
      baseURL: "https://polza.ai/api/v1",
      // Retries (with Polza's pauses and a time budget) are done by the caller.
      maxRetries: 0,
      timeout: 120_000,
    });
  }

  async extractBookData(
    images: Array<{ url: string }>,
    prompt: string,
    model: string = DEFAULT_VISION_MODEL,
  ): Promise<IExtractionResult> {
    return (await this.extractBookDataDetailed(images, prompt, model)).data;
  }

  /** Same as extractBookData, plus Polza's usage (tokens, `cost_rub`). A JSON parse failure
   * throws an error carrying `rawResponse` (the model's text). */
  async extractBookDataDetailed(
    images: Array<{ url: string }>,
    prompt: string,
    model: string = DEFAULT_VISION_MODEL,
  ): Promise<{ data: IExtractionResult; usage: VisionUsage; finishReason?: string }> {
    const imageContents = images.map(({ url }) => ({
      type: "image_url" as const,
      image_url: { url },
    }));

    const requestBody: ChatCompletionCreateParamsNonStreaming = {
      model,
      // Room for a model that reasons anyway: on 2026-12-14 gpt-6-luna spent all 1500 on
      // reasoning and returned an empty answer. A cap, not a charge — Gemini answers in ~600.
      max_tokens: 3000,
      response_format: { type: "json_object" as const },
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: prompt }, ...imageContents],
        },
      ],
      // Many models reason by default (gpt-6-luna, qwen3.6-plus, gemini-3.1-flash-lite-preview…):
      // thinking eats max_tokens, time and money; reading a book's photos needs none. Polza honours
      // only `reasoning: { effort }` — `reasoning_effort: "none"` is ignored. Tested 2026-12-14/15:
      // luna 1500 reasoning tokens and no answer → 470 tokens, ~10 s, 0.3 ₽; qwen3.6-plus 161 s,
      // 1.92 ₽ → 16 s, 0.58 ₽. glm-5.3-flash ignores it (not in the catalogue).
      ...({ reasoning: { effort: "none" } } as object),
    };

    const response = await this.client.chat.completions
      .create(requestBody)
      .catch((err: any) => {
        console.error("[GeminiVisionExtractor] HTTP error from Polza.AI");
        console.error("[GeminiVisionExtractor] HTTP status:", err?.status);
        console.error("[GeminiVisionExtractor] Error message:", err?.message);
        console.error(
          "[GeminiVisionExtractor] Error body:",
          JSON.stringify(err?.error ?? err?.response?.data ?? null),
        );
        throw err;
      });

    const choice = response.choices[0];
    const raw = choice?.message?.content || "";
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
    if (!cleaned) {
      console.error("[GeminiVisionExtractor] Empty response from AI");
      console.error(
        "[GeminiVisionExtractor] finish_reason:",
        choice?.finish_reason,
      );
      console.error(
        "[GeminiVisionExtractor] usage:",
        JSON.stringify(response.usage),
      );
      console.error(
        "[GeminiVisionExtractor] message.refusal:",
        choice?.message?.refusal,
      );
      console.error(
        "[GeminiVisionExtractor] raw content repr:",
        JSON.stringify(raw),
      );
      console.error(
        "[GeminiVisionExtractor] image_urls:",
        images.map((i) => i.url),
      );
      throw new Error(
        "AI returned empty response. Possibly image URL expired or inaccessible.",
      );
    }
    const usage = response.usage as (typeof response.usage & { cost_rub?: number; cost?: number }) | undefined;
    const visionUsage: VisionUsage = {
      promptTokens: usage?.prompt_tokens,
      completionTokens: usage?.completion_tokens,
      costRub: usage?.cost_rub ?? usage?.cost,
    };
    try {
      return {
        data: JSON.parse(cleaned) as IExtractionResult,
        usage: visionUsage,
        finishReason: choice?.finish_reason ?? undefined,
      };
    } catch (err) {
      console.error("[GeminiVisionExtractor] JSON parse failed");
      console.error(
        "[GeminiVisionExtractor] finish_reason:",
        choice?.finish_reason,
      );
      console.error(
        "[GeminiVisionExtractor] usage:",
        JSON.stringify(response.usage),
      );
      console.error("[GeminiVisionExtractor] raw response length:", raw.length);
      console.error("[GeminiVisionExtractor] raw response:\n", raw);
      if (err && typeof err === "object") Object.assign(err, { rawResponse: raw, usage: visionUsage });
      throw err;
    }
  }
}
