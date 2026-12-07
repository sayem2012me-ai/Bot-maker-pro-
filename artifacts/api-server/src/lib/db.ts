import { and, desc, eq } from "drizzle-orm";
import {
  botsTable,
  conversationHistoryTable,
  db,
} from "@workspace/db";
import { AsyncLocalStorage } from "node:async_hooks";

export type BotCommandContext = {
  botId: number;
  botName: string;
};

const botCommandContext = new AsyncLocalStorage<BotCommandContext>();

export function withBotCommandContext<T>(
  context: BotCommandContext,
  callback: () => T,
): T {
  return botCommandContext.run(context, callback);
}

export function currentBotCommandContext(): BotCommandContext | undefined {
  return botCommandContext.getStore();
}

export async function getBotById(botId: number) {
  const rows = await db.select().from(botsTable).where(eq(botsTable.id, botId)).limit(1);
  return rows[0] ?? null;
}

export async function getSiteConfig(botId = botCommandContext.getStore()?.botId) {
  if (botId === undefined) return { botName: "Bot", discordApplicationId: undefined };
  const bot = await getBotById(botId);
  if (!bot) return { botName: "Bot", discordApplicationId: undefined };
  return {
    botName: bot.name,
    discordApplicationId: bot.discordClientId ?? undefined,
    discordServerInvite: undefined,
    discordContact: undefined,
  };
}

const memoryChannel = (guildId: string) => `command-pack:guild:${guildId}`;

export async function getAiConversationMemory(
  botId: number,
  guildId: string,
  userId: string,
  limit = 12,
): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
  const rows = await db
    .select({ messages: conversationHistoryTable.messages })
    .from(conversationHistoryTable)
    .where(
      and(
        eq(conversationHistoryTable.botId, botId),
        eq(conversationHistoryTable.discordUserId, userId),
        eq(conversationHistoryTable.channelId, memoryChannel(guildId)),
      ),
    )
    .limit(1);
  const messages = Array.isArray(rows[0]?.messages) ? rows[0].messages : [];
  return (messages as Array<{ role?: unknown; content?: unknown }>)
    .filter(
      (message): message is { role: "user" | "assistant"; content: string } =>
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string",
    )
    .slice(-Math.max(1, Math.min(limit, 30)));
}

export async function appendAiConversationMemory(
  botId: number,
  guildId: string,
  userId: string,
  role: "user" | "assistant",
  content: string,
): Promise<void> {
  const channelId = memoryChannel(guildId);
  const rows = await db
    .select({ messages: conversationHistoryTable.messages })
    .from(conversationHistoryTable)
    .where(
      and(
        eq(conversationHistoryTable.botId, botId),
        eq(conversationHistoryTable.discordUserId, userId),
        eq(conversationHistoryTable.channelId, channelId),
      ),
    )
    .limit(1);
  const prior = Array.isArray(rows[0]?.messages) ? rows[0].messages : [];
  const messages = [
    ...(prior as Array<{ role: "user" | "assistant"; content: string }>),
    { role, content: content.slice(0, 4000) },
  ].slice(-20);
  await db
    .insert(conversationHistoryTable)
    .values({ botId, discordUserId: userId, channelId, messages })
    .onConflictDoUpdate({
      target: [
        conversationHistoryTable.botId,
        conversationHistoryTable.discordUserId,
        conversationHistoryTable.channelId,
      ],
      set: { messages, updatedAt: new Date() },
    });
}

export async function listLatestBotCommandStates<T>(
  table: any,
  botId: number,
  guildId: string,
  limit = 20,
): Promise<T[]> {
  return db
    .select()
    .from(table)
    .where(and(eq(table.botId, botId), eq(table.guildId, guildId)))
    .orderBy(desc(table.updatedAt))
    .limit(limit) as Promise<T[]>;
}
