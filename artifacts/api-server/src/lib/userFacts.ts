import { db, userFactsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { logger } from "./logger";

export async function rememberFact(
  botId: number,
  discordUserId: string,
  factKey: string,
  factValue: string,
): Promise<void> {
  try {
    await db
      .insert(userFactsTable)
      .values({
        botId,
        discordUserId,
        factKey: factKey.toLowerCase().trim().slice(0, 100),
        factValue: factValue.trim().slice(0, 2000),
      })
      .onConflictDoUpdate({
        target: [
          userFactsTable.botId,
          userFactsTable.discordUserId,
          userFactsTable.factKey,
        ],
        set: { factValue: factValue.trim().slice(0, 2000), updatedAt: new Date() },
      });
  } catch (err) {
    logger.error({ err, botId, discordUserId }, "Failed to store user fact");
  }
}

export async function recallFacts(
  botId: number,
  discordUserId: string,
): Promise<{ factKey: string; factValue: string }[]> {
  try {
    const rows = await db
      .select()
      .from(userFactsTable)
      .where(
        and(
          eq(userFactsTable.botId, botId),
          eq(userFactsTable.discordUserId, discordUserId),
        ),
      );
    return rows.map((r) => ({ factKey: r.factKey, factValue: r.factValue }));
  } catch (err) {
    logger.error({ err, botId, discordUserId }, "Failed to recall user facts");
    return [];
  }
}

export async function recallAllUserFacts(
  botId: number,
): Promise<{ discordUserId: string; factKey: string; factValue: string }[]> {
  try {
    const rows = await db
      .select()
      .from(userFactsTable)
      .where(eq(userFactsTable.botId, botId));
    return rows.map((r) => ({
      discordUserId: r.discordUserId,
      factKey: r.factKey,
      factValue: r.factValue,
    }));
  } catch (err) {
    logger.error({ err, botId }, "Failed to recall all user facts");
    return [];
  }
}

export function buildFactContext(facts: { factKey: string; factValue: string }[]): string {
  if (facts.length === 0) return "";
  const lines = facts.map((f) => `- ${f.factKey}: ${f.factValue}`).join("\n");
  return `\n\nThings you remember about this user:\n${lines}`;
}

export function extractAndRememberFact(
  botId: number,
  discordUserId: string,
  instruction: string,
): { factKey: string; factValue: string } | null {
  // Very simple heuristic for "remember that I like X" or "my name is X"
  const lower = instruction.toLowerCase();
  const rememberPrefixes = [
    "remember that",
    "remember my",
    "remember: ",
    "note that",
    "i am ",
    "my name is",
    "my name's",
    "call me",
    "i like",
    "i prefer",
    "i want",
  ];

  for (const prefix of rememberPrefixes) {
    if (lower.startsWith(prefix) || lower.includes(" " + prefix)) {
      const idx = lower.indexOf(prefix);
      const raw = instruction.slice(idx + prefix.length).trim();
      const cleaned = raw.replace(/^i am /i, "").replace(/^my /i, "").replace(/^that /i, "");

      // Try to split into key:value around first "is" or "are"
      const isMatch = cleaned.match(/^(.+?)\s+(is|are)\s+(.+)$/is);
      if (isMatch) {
        const key = isMatch[1].trim();
        const value = isMatch[3].trim();
        rememberFact(botId, discordUserId, key, value);
        return { factKey: key, factValue: value };
      }

      // Otherwise store the whole thing under a generated key
      const key = "note";
      rememberFact(botId, discordUserId, key, cleaned);
      return { factKey: key, factValue: cleaned };
    }
  }

  return null;
}
