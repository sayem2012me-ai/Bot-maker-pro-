import { pgTable, text, serial, timestamp, boolean, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const botsTable = pgTable(
  "bots",
  {
    id: serial("id").primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    name: text("name").notNull(),
    platform: text("platform").notNull().default("discord"),
    botMode: text("bot_mode").$type<"ai" | "commands" | "all">().notNull().default("ai"),
    discordToken: text("discord_token"),
    discordClientId: text("discord_client_id"),
    telegramToken: text("telegram_token"),
    openRouterApiKey: text("open_router_api_key").notNull(),
    openRouterModel: text("open_router_model").notNull(),
    systemPrompt: text("system_prompt").notNull(),
    commandPrefix: text("command_prefix"),
    maxHistory: integer("max_history").notNull().default(1000),
    isRunning: boolean("is_running").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("bots_user_name_idx").on(table.clerkUserId, table.name),
  ],
);

export const insertBotSchema = createInsertSchema(botsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertBot = z.infer<typeof insertBotSchema>;
export type Bot = typeof botsTable.$inferSelect;
