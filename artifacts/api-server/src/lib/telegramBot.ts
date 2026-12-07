import { logger } from "./logger";

export type TelegramUser = {
  id: number;
  is_bot?: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
};

export type TelegramMessage = {
  message_id: number;
  chat: {
    id: number;
    type: "private" | "group" | "supergroup" | "channel";
    title?: string;
    username?: string;
  };
  from?: TelegramUser;
  text?: string;
  reply_to_message?: {
    from?: TelegramUser;
  };
};

type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
};

type TelegramApiResponse<T> = {
  ok: boolean;
  result?: T;
  description?: string;
};

type TelegramBotUser = TelegramUser & {
  can_join_groups?: boolean;
  can_read_all_group_messages?: boolean;
  supports_inline_queries?: boolean;
};

export type TelegramRuntime = {
  token: string;
  botId: number;
  username: string;
  telegramUserId: number;
  abortController: AbortController;
  offset: number;
  stopped: boolean;
};

export type TelegramMessageHandler = (
  message: TelegramMessage,
  runtime: TelegramRuntime,
) => Promise<void>;

function apiUrl(token: string, method: string): string {
  return `https://api.telegram.org/bot${token}/${method}`;
}

async function callTelegramApi<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(apiUrl(token, method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const payload = (await response.json()) as TelegramApiResponse<T>;
  if (!response.ok || !payload.ok || payload.result === undefined) {
    throw new Error(
      `Telegram ${method} failed (${response.status}): ${payload.description || "Unknown Telegram API error"}`,
    );
  }
  return payload.result;
}

async function pollTelegramUpdates(
  runtime: TelegramRuntime,
  onMessage: TelegramMessageHandler,
): Promise<void> {
  while (!runtime.stopped) {
    try {
      const updates = await callTelegramApi<TelegramUpdate[]>(
        runtime.token,
        "getUpdates",
        {
          offset: runtime.offset,
          timeout: 25,
          allowed_updates: ["message"],
        },
        runtime.abortController.signal,
      );

      for (const update of updates) {
        runtime.offset = update.update_id + 1;
        if (update.message) {
          await onMessage(update.message, runtime);
        }
      }
    } catch (err) {
      if (runtime.stopped) return;
      logger.error(
        { err, botId: runtime.botId },
        "Telegram polling request failed",
      );
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

export async function startTelegramPolling(
  botId: number,
  token: string,
  onMessage: TelegramMessageHandler,
): Promise<TelegramRuntime> {
  // Long polling and a Telegram webhook cannot be active at the same time.
  await callTelegramApi(token, "deleteWebhook", { drop_pending_updates: false });
  const bot = await callTelegramApi<TelegramBotUser>(token, "getMe");
  const runtime: TelegramRuntime = {
    token,
    botId,
    username: bot.username || bot.first_name,
    telegramUserId: bot.id,
    abortController: new AbortController(),
    offset: 0,
    stopped: false,
  };

  void pollTelegramUpdates(runtime, onMessage);
  return runtime;
}

export async function stopTelegramPolling(
  runtime: TelegramRuntime,
): Promise<void> {
  runtime.stopped = true;
  runtime.abortController.abort();
}

export async function sendTelegramMessage(
  runtime: TelegramRuntime,
  chatId: number,
  text: string,
): Promise<void> {
  await callTelegramApi(runtime.token, "sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  });
}

export function startTelegramTyping(
  runtime: TelegramRuntime,
  chatId: number,
): () => void {
  let stopped = false;
  let interval: ReturnType<typeof setInterval> | undefined;

  const sendTypingAction = async () => {
    if (stopped) return;

    try {
      await callTelegramApi<boolean>(runtime.token, "sendChatAction", {
        chat_id: chatId,
        action: "typing",
      });
    } catch (err) {
      logger.debug({ err, botId: runtime.botId }, "Could not send Telegram typing indicator");
    }
  };

  void sendTypingAction();
  interval = setInterval(() => void sendTypingAction(), 4000);

  return () => {
    stopped = true;
    if (interval) clearInterval(interval);
  };
}

export async function sendTelegramPhoto(
  runtime: TelegramRuntime,
  chatId: number,
  buffer: Buffer,
  mediaType: string,
  caption: string,
): Promise<void> {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  const imageBytes = Uint8Array.from(buffer);
  form.append(
    "photo",
    new Blob([imageBytes.buffer as ArrayBuffer], { type: mediaType }),
    `generated-image.${mediaType.includes("jpeg") ? "jpg" : "png"}`,
  );

  const response = await fetch(apiUrl(runtime.token, "sendPhoto"), {
    method: "POST",
    body: form,
  });
  const payload = (await response.json()) as TelegramApiResponse<unknown>;
  if (!response.ok || !payload.ok) {
    throw new Error(
      `Telegram sendPhoto failed (${response.status}): ${payload.description || "Unknown Telegram API error"}`,
    );
  }
}