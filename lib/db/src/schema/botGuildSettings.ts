import { integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const botGuildSettingsTable = pgTable(
  "bot_guild_settings",
  {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    botId: integer("bot_id").notNull(),
    guildId: text("guild_id").notNull(),
    settings: jsonb("settings").notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bot_guild_settings_bot_guild_idx").on(table.botId, table.guildId),
  ],
);

export type BotGuildSettingsRow = typeof botGuildSettingsTable.$inferSelect;
