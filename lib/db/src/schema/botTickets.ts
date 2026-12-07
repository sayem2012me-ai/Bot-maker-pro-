import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export type BotTicketStatus = "open" | "closed";

export const botTicketsTable = pgTable(
  "bot_tickets",
  {
    id: integer("id").generatedAlwaysAsIdentity().primaryKey(),
    botId: integer("bot_id").notNull(),
    guildId: text("guild_id").notNull(),
    channelId: text("channel_id").notNull(),
    panelMessageId: text("panel_message_id"),
    creatorId: text("creator_id").notNull(),
    creatorName: text("creator_name").notNull(),
    categoryId: text("category_id").notNull(),
    categoryName: text("category_name").notNull(),
    welcomeMessage: text("welcome_message").notNull().default("Welcome to support."),
    status: text("status").$type<BotTicketStatus>().notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bot_tickets_bot_channel_uidx").on(table.botId, table.channelId),
    index("bot_tickets_bot_guild_id_idx").on(table.botId, table.guildId, table.id),
    index("bot_tickets_bot_guild_owner_category_idx").on(
      table.botId,
      table.guildId,
      table.creatorId,
      table.categoryId,
      table.status,
    ),
  ],
);

export type BotTicketRow = typeof botTicketsTable.$inferSelect;
