import { pgTable, text, serial, jsonb, timestamp, uniqueIndex, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const conversationHistoryTable = pgTable(
  "conversation_history",
  {
    id: serial("id").primaryKey(),
    botId: integer("bot_id").notNull(),
    discordUserId: text("discord_user_id").notNull(),
    channelId: text("channel_id").notNull(),
    messages: jsonb("messages").notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("conversation_history_bot_user_channel_idx").on(
      table.botId,
      table.discordUserId,
      table.channelId,
    ),
  ],
);

export const insertConversationHistorySchema = createInsertSchema(
  conversationHistoryTable,
).omit({ id: true, updatedAt: true });

export type InsertConversationHistory = z.infer<
  typeof insertConversationHistorySchema
>;
export type ConversationHistory = typeof conversationHistoryTable.$inferSelect;
