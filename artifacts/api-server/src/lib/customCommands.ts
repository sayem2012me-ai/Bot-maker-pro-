import { db, userCommandsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { logger } from "./logger";

export type UserCommand = {
  id: number;
  botId: number;
  ownerDiscordUserId: string;
  trigger: string;
  response: string;
};

export async function findUserCommand(
  botId: number,
  ownerDiscordUserId: string,
  trigger: string,
): Promise<UserCommand | null> {
  const rows = await db
    .select()
    .from(userCommandsTable)
    .where(
      and(
        eq(userCommandsTable.botId, botId),
        eq(userCommandsTable.ownerDiscordUserId, ownerDiscordUserId),
        eq(userCommandsTable.trigger, trigger.toLowerCase().trim()),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function createUserCommand(
  botId: number,
  ownerDiscordUserId: string,
  trigger: string,
  response: string,
): Promise<UserCommand> {
  const rows = await db
    .insert(userCommandsTable)
    .values({
      botId,
      ownerDiscordUserId,
      trigger: trigger.toLowerCase().trim(),
      response: response.trim(),
    })
    .onConflictDoUpdate({
      target: [
        userCommandsTable.botId,
        userCommandsTable.ownerDiscordUserId,
        userCommandsTable.trigger,
      ],
      set: { response: response.trim(), updatedAt: new Date() },
    })
    .returning();

  return rows[0];
}

export async function deleteUserCommand(
  botId: number,
  ownerDiscordUserId: string,
  trigger: string,
): Promise<boolean> {
  const result = await db
    .delete(userCommandsTable)
    .where(
      and(
        eq(userCommandsTable.botId, botId),
        eq(userCommandsTable.ownerDiscordUserId, ownerDiscordUserId),
        eq(userCommandsTable.trigger, trigger.toLowerCase().trim()),
      ),
    );

  return (result.rowCount ?? 0) > 0;
}

export async function extractAndStoreCommand(
  botId: number,
  discordUserId: string,
  instruction: string,
): Promise<{ trigger: string; response: string } | null> {
  // Heuristic parser for user instructions like:
  // "when I say !ip say ip=... port=..."
  // "if someone says !ip you say ip=..."
  // "remember: !ip -> ip=..."
  const lower = instruction.toLowerCase();
  const prefixes = ["when i say", "if someone says", "if someone chat", "if anyone says", "remember:", "memorize:"];
  let start = -1;
  for (const prefix of prefixes) {
    const idx = lower.indexOf(prefix);
    if (idx !== -1) {
      start = idx + prefix.length;
      break;
    }
  }
  if (start === -1) return null;

  const rest = instruction.slice(start).trim();

  // Match a trigger word starting with ! or a plain word, then a separator, then the response
  const triggerMatch = rest.match(/^([!\w]+)\s*(?:say|reply|answer|->|=>|is|=|,|:)\s*(.+)$/is);
  if (!triggerMatch) return null;

  const trigger = triggerMatch[1].trim().toLowerCase();
  const response = triggerMatch[2].trim();
  if (!trigger || !response) return null;

  try {
    await createUserCommand(botId, discordUserId, trigger, response);
    return { trigger, response };
  } catch (err) {
    logger.error({ err, botId, discordUserId }, "Failed to store user command");
    return null;
  }
}
