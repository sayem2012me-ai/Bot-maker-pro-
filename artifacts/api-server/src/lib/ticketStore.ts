import { and, desc, eq, sql } from "drizzle-orm";
import { botTicketsTable, db, type BotTicketRow, type BotTicketStatus } from "@workspace/db";

export type { BotTicketRow, BotTicketStatus };

export type { BotTicketRow, BotTicketStatus };

export type NewBotTicket = Pick<
  BotTicketRow,
  "botId" | "guildId" | "channelId" | "creatorId" | "creatorName" | "categoryId" | "categoryName" | "welcomeMessage"
> & Partial<Pick<BotTicketRow, "createdAt" | "panelMessageId" | "status" | "closedAt">>;

export async function getTicketById(botId: number, guildId: string, ticketId: number) {
  const [ticket] = await db
    .select()
    .from(botTicketsTable)
    .where(and(eq(botTicketsTable.botId, botId), eq(botTicketsTable.guildId, guildId), eq(botTicketsTable.id, ticketId)))
    .limit(1);
  return ticket ?? null;
}

export async function getTicketByChannel(botId: number, guildId: string, channelId: string) {
  const [ticket] = await db
    .select()
    .from(botTicketsTable)
    .where(and(eq(botTicketsTable.botId, botId), eq(botTicketsTable.guildId, guildId), eq(botTicketsTable.channelId, channelId)))
    .limit(1);
  return ticket ?? null;
}

export async function createOrGetTicket(input: NewBotTicket) {
  const [created] = await db
    .insert(botTicketsTable)
    .values(input)
    .onConflictDoNothing({ target: [botTicketsTable.botId, botTicketsTable.channelId] })
    .returning();
  if (created) return created;
  const existing = await getTicketByChannel(input.botId, input.guildId, input.channelId);
  if (!existing) throw new Error("Ticket record could not be created or recovered.");
  return existing;
}

export async function listGuildTickets(botId: number, guildId: string, page: number, pageSize: number) {
  const where = and(eq(botTicketsTable.botId, botId), eq(botTicketsTable.guildId, guildId));
  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(botTicketsTable)
    .where(where);
  const total = Number(countRow?.count ?? 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.max(0, Math.min(Math.floor(page), pageCount - 1));
  const tickets = await db
    .select()
    .from(botTicketsTable)
    .where(where)
    .orderBy(desc(botTicketsTable.id))
    .limit(pageSize)
    .offset(safePage * pageSize);
  return { tickets, total, page: safePage, pageCount };
}

export async function updateTicketStatus(botId: number, guildId: string, ticketId: number, status: BotTicketStatus) {
  const now = new Date();
  const [ticket] = await db
    .update(botTicketsTable)
    .set({ status, closedAt: status === "closed" ? now : null, updatedAt: now })
    .where(and(eq(botTicketsTable.botId, botId), eq(botTicketsTable.guildId, guildId), eq(botTicketsTable.id, ticketId)))
    .returning();
  return ticket ?? null;
}

export async function saveTicketPanelMessageId(botId: number, guildId: string, channelId: string, messageId: string) {
  const [ticket] = await db
    .update(botTicketsTable)
    .set({ panelMessageId: messageId, updatedAt: new Date() })
    .where(and(eq(botTicketsTable.botId, botId), eq(botTicketsTable.guildId, guildId), eq(botTicketsTable.channelId, channelId)))
    .returning();
  return ticket ?? null;
}
