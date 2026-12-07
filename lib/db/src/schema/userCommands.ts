import { pgTable, text, serial, timestamp, uniqueIndex, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const userCommandsTable = pgTable(
  "user_commands",
  {
    id: serial("id").primaryKey(),
    botId: integer("bot_id").notNull(),
    ownerDiscordUserId: text("owner_discord_user_id").notNull(),
    trigger: text("trigger").notNull(),
    response: text("response").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("user_commands_bot_owner_trigger_idx").on(
      table.botId,
      table.ownerDiscordUserId,
      table.trigger,
    ),
  ],
);

export const insertUserCommandSchema = createInsertSchema(userCommandsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUserCommand = z.infer<typeof insertUserCommandSchema>;
export type UserCommand = typeof userCommandsTable.$inferSelect;
