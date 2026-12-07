import { logger } from "./logger";

export type OpenRouterModel = {
  id: string;
  name: string;
  description?: string | null;
  pricing?: {
    prompt?: number | null;
    completion?: number | null;
  } | null;
};

export async function fetchOpenRouterModels(
  apiKey: string,
): Promise<OpenRouterModel[]> {
  const response = await fetch("https://openrouter.ai/api/v1/models", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "https://replit.com",
      "X-Title": "Discord Bot Maker",
    },
  });

  if (!response.ok) {
    const text = await response.text();
    logger.warn(
      { status: response.status, body: text },
      "OpenRouter models fetch failed",
    );
    throw new Error(
      `OpenRouter returned ${response.status}: ${text.slice(0, 200)}`,
    );
  }

  const data = (await response.json()) as { data?: unknown };
  const rawModels: unknown[] = Array.isArray(data?.data) ? data.data : [];

  return rawModels.map((model: unknown) => {
    const m = model as Record<string, unknown>;
    return {
      id: String(m.id ?? ""),
      name: String(m.name ?? m.id ?? ""),
      description: m.description ? String(m.description) : null,
      pricing: m.pricing
        ? {
            prompt:
              typeof (m.pricing as Record<string, unknown>).prompt === "number"
                ? ((m.pricing as Record<string, unknown>).prompt as number)
                : null,
            completion:
              typeof (m.pricing as Record<string, unknown>).completion ===
              "number"
                ? ((m.pricing as Record<string, unknown>).completion as number)
                : null,
          }
        : null,
    };
  });
}

export type ConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

type OpenRouterImageModel = {
  id: string;
  architecture?: {
    output_modalities?: string[];
  };
  supported_parameters?: Record<string, unknown>;
};

export type GeneratedOpenRouterImage = {
  buffer: Buffer;
  mediaType: string;
  model: string;
};

const DEFAULT_IMAGE_MODEL = "openai/gpt-image-1";

async function selectOpenRouterImageModel(
  apiKey: string,
  preferredModel?: string,
): Promise<{ id: string; supportedParameters: Record<string, unknown> }> {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/images/models", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://replit.com",
        "X-Title": "Discord Bot Maker",
      },
    });

    if (response.ok) {
      const data = (await response.json()) as { data?: OpenRouterImageModel[] };
      const models = Array.isArray(data.data)
        ? data.data.filter((model) => {
            const outputModalities = model.architecture?.output_modalities;
            return (
              !outputModalities ||
              outputModalities.some((modality) => modality.toLowerCase() === "image")
            );
          })
        : [];

      const preferredIds = [
        preferredModel,
        DEFAULT_IMAGE_MODEL,
        "openai/gpt-image-2",
        "bytedance-seed/seedream-4.5",
      ].filter((id): id is string => Boolean(id));
      const selected =
        preferredIds.map((id) => models.find((model) => model.id === id)).find(Boolean) ??
        models[0];

      if (selected) {
        return {
          id: selected.id,
          supportedParameters: selected.supported_parameters ?? {},
        };
      }
    }
  } catch (err) {
    logger.warn({ err }, "Failed to discover OpenRouter image models");
  }

  return { id: DEFAULT_IMAGE_MODEL, supportedParameters: {} };
}

export async function generateOpenRouterImage(
  apiKey: string,
  prompt: string,
  preferredModel?: string,
): Promise<GeneratedOpenRouterImage> {
  const selectedModel = await selectOpenRouterImageModel(apiKey, preferredModel);
  const body: Record<string, unknown> = {
    model: selectedModel.id,
    prompt: prompt.slice(0, 4000),
    n: 1,
  };

  if ("aspect_ratio" in selectedModel.supportedParameters) {
    body.aspect_ratio = "1:1";
  }
  if ("output_format" in selectedModel.supportedParameters) {
    body.output_format = "png";
  }

  const response = await fetch("https://openrouter.ai/api/v1/images", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "https://replit.com",
      "X-Title": "Discord Bot Maker",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    logger.warn(
      { status: response.status, model: selectedModel.id, body: text },
      "OpenRouter image generation failed",
    );
    throw new Error(
      `OpenRouter image generation returned ${response.status}: ${text.slice(0, 200)}`,
    );
  }

  const data = (await response.json()) as {
    data?: { b64_json?: string; media_type?: string }[];
  };
  const image = data.data?.[0];

  if (!image?.b64_json) {
    throw new Error("OpenRouter returned no generated image.");
  }

  return {
    buffer: Buffer.from(image.b64_json, "base64"),
    mediaType: image.media_type || "image/png",
    model: selectedModel.id,
  };
}

export async function generateOpenRouterReply(
  apiKey: string,
  model: string,
  systemPrompt: string,
  history: ConversationMessage[],
): Promise<string> {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "https://replit.com",
      "X-Title": "Discord Bot Maker",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        ...history,
      ],
      max_tokens: 1024,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    logger.warn(
      { status: response.status, body: text },
      "OpenRouter chat completion failed",
    );
    throw new Error(
      `OpenRouter returned ${response.status}: ${text.slice(0, 200)}`,
    );
  }

  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const reply = data?.choices?.[0]?.message?.content ?? "";

  if (!reply) {
    throw new Error("OpenRouter returned an empty reply.");
  }

  return reply;
}
