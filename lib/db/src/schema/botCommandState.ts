import { integer, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const corwinUserStateTable = pgTable(
  "corwin_user_state",
  {
    id: serial("id").primaryKey(),
    botId: integer("bot_id").notNull(),
    guildId: text("guild_id").notNull(),
    userId: text("user_id").notNull(),
    coins: integer("coins").notNull().default(100),
    xp: integer("xp").notNull().default(0),
    level: integer("level").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("corwin_user_state_bot_guild_user_idx").on(table.botId, table.guildId, table.userId),
  ],
);

export const additionalCommandStateTable = pgTable(
  "additional_command_state",
  {
    id: serial("id").primaryKey(),
    botId: integer("bot_id").notNull(),
    guildId: text("guild_id").notNull(),
    category: text("category").notNull(),
    subcommand: text("subcommand").notNull(),
    lastUserId: text("last_user_id"),
    lastInput: text("last_input"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("additional_command_state_bot_guild_category_subcommand_idx").on(
      table.botId,
      table.guildId,
      table.category,
      table.subcommand,
    ),
  ],
);
