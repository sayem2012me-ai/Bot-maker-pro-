import { pgTable, text, serial, timestamp, uniqueIndex, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const userFactsTable = pgTable(
  "user_facts",
  {
    id: serial("id").primaryKey(),
    botId: integer("bot_id").notNull(),
    discordUserId: text("discord_user_id").notNull(),
    factKey: text("fact_key").notNull(),
    factValue: text("fact_value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("user_facts_bot_user_key_idx").on(
      table.botId,
      table.discordUserId,
      table.factKey,
    ),
  ],
);

export const insertUserFactSchema = createInsertSchema(userFactsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertUserFact = z.infer<typeof insertUserFactSchema>;
export type UserFact = typeof userFactsTable.$inferSelect;
