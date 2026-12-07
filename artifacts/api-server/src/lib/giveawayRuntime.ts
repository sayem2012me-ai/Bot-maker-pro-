export type GiveawaySelectionMode = "random" | "manual";

export type GiveawayRecord = {
  id: string;
  botId: number;
  guildId: string;
  name: string;
  prize: string;
  duration: string;
  endAt: number;
  channelId: string;
  messageId?: string;
  createdBy: string;
  selectionMode: GiveawaySelectionMode;
  entrants: Map<string, string>;
  manualWinnerId?: string;
  ended: boolean;
};

const giveaways = new Map<string, GiveawayRecord>();

export function giveawayKey(botId: number, guildId: string) { return `${botId}:${guildId}`; }
export function getGiveaway(botId: number, guildId: string) { return giveaways.get(giveawayKey(botId, guildId)); }
export function saveGiveaway(record: GiveawayRecord) { giveaways.set(giveawayKey(record.botId, record.guildId), record); return record; }
export function clearGiveaway(botId: number, guildId: string) { giveaways.delete(giveawayKey(botId, guildId)); }
export function randomEntrant(record: GiveawayRecord) { const entries = Array.from(record.entrants.keys()); return entries.length ? entries[Math.floor(Math.random() * entries.length)] : undefined; }
export function addGiveawayEntrant(record: GiveawayRecord, userId: string, displayName: string) { record.entrants.set(userId, displayName); }
export function giveawayEntries(record: GiveawayRecord) { return record.entrants.size; }
