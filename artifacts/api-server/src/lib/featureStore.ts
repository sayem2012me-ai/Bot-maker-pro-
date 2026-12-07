import { and, eq } from "drizzle-orm";
import { db, botGuildSettingsTable } from "@workspace/db";

export type GuildFeatureSettings = Record<string, any> & {
  adminRoleIds: string[];
  adminUserIds: string[];
  extraOwnerIds: string[];
  coOwnerIds: string[];
  modRoleIds: string[];
  modUserIds: string[];
  staffRoleIds: string[];
  botRoleIds: string[];
  selfRoleIds: string[];
  dropdownRoleIds: string[];
  mutedUserIds: string[];
  xpFrozenUserIds: string[];
  autoRoleIds: string[];
  antiPingUserIds: string[];
  authorizedLinkRoleIds: string[];
  autoModIgnoreRoleIds: string[];
  autoModIgnoreChannelIds: string[];
  lockdownChannelIds: string[];
  mediaLockChannelIds: string[];
  slurTerms: string[];
  warningRecords: Array<{ id?: string | number; userId: string; reason: string; createdAt: number }>;
  xpAdjustments: Record<string, number>;
  levelRoles: Array<{ level: number; roleId: string }>;
  counterChannels: Record<string, string>;
  metricSnapshots: Array<{ userId: string; day: string; textCount: number; voiceSeconds: number }>;
  backupSnapshots: Array<Record<string, any>>;
  jailRoleBackups: Array<{ userId: string; roleIds: string[] }>;
  reactionRoles: Array<{ messageId: string; emoji: string; roleId: string; mode?: string }>;
  ticketCategories: Array<Record<string, any>>;
  ticketRoutingRoleIds: string[];
  ticketListChannelId: string | null;
  ticketListMessageId: string | null;
  logChannels: Record<string, string | null>;
  logToggles: Record<string, boolean>;
  autoModTuning: {
    customWords: string[];
    maxCaps: number;
    maxEmojis: number;
    maxLines: number;
    maxMentions: number;
  };
  securityTuning: { punishment: string; timeoutDurationMinutes: number };
  antiNuke: {
    enabled: boolean;
    maxBans: number;
    maxKicks: number;
    maxChannelDeletes: number;
    windowSeconds: number;
    trustedUserIds: string[];
  };
  maintenance: { enabled: boolean; autoCreate: boolean; categoryName: string; themeUrl: string | null };
  levelAnnouncement: { enabled: boolean; channelId: string | null; message: string };
};

export const defaultGuildFeatureSettings: GuildFeatureSettings = {
  prefix: "!",
  adminRoleIds: [],
  adminUserIds: [],
  extraOwnerIds: [],
  coOwnerIds: [],
  modRoleIds: [],
  modUserIds: [],
  staffRoleIds: [],
  botRoleIds: [],
  selfRoleIds: [],
  dropdownRoleIds: [],
  mutedUserIds: [],
  xpFrozenUserIds: [],
  autoRoleIds: [],
  antiPingUserIds: [],
  authorizedLinkRoleIds: [],
  autoModIgnoreRoleIds: [],
  autoModIgnoreChannelIds: [],
  lockdownChannelIds: [],
  mediaLockChannelIds: [],
  slurTerms: [],
  warningRecords: [],
  xpAdjustments: {},
  levelRoles: [],
  counterChannels: {},
  metricSnapshots: [],
  backupSnapshots: [],
  jailRoleBackups: [],
  reactionRoles: [],
  ticketCategories: [],
  ticketRoutingRoleIds: [],
  ticketListChannelId: null,
  ticketListMessageId: null,
  ticketCategoryId: null,
  ticketTranscriptChannelId: null,
  ticketPanel: {
    title: "Support",
    description: "Choose a category to open a support ticket.",
    buttonLabel: "Create ticket",
    selectorPlaceholder: "Choose a ticket category",
    rules: "",
    footer: "",
    color: "#5865f2",
  },
  welcomeChannelId: null,
  welcomeMessage: "Welcome {user} to {server}!",
  welcomeDisplay: "text",
  leaveChannelId: null,
  leaveMessage: "{username} left {server}.",
  logChannelId: null,
  logChannels: {},
  logToggles: { members: true, messages: true, mod: true, voice: true },
  boostChannelId: null,
  boostMessage: "{user} boosted {server}!",
  boostLog: { channelId: null, color: "#f47fff" },
  autoModEnabled: false,
  capsSpamEnabled: false,
  emojiSpamEnabled: false,
  slurFilterEnabled: false,
  linkRestrictionEnabled: false,
  linkTrapEnabled: false,
  metricsEnabled: false,
  metricTextLimit: 500,
  spamLimit: 6,
  spamWindowSeconds: 8,
  textXpPerMessage: 10,
  voiceXpPerMinute: 5,
  levelingEnabled: false,
  voiceTimeTrackingEnabled: false,
  levelAnnouncement: { enabled: false, channelId: null, message: "{user} reached level {level}!" },
  autoModTuning: { customWords: [], maxCaps: 80, maxEmojis: 10, maxLines: 8, maxMentions: 5 },
  securityTuning: { punishment: "timeout", timeoutDurationMinutes: 10 },
  antiNuke: {
    enabled: false,
    maxBans: 3,
    maxKicks: 3,
    maxChannelDeletes: 3,
    windowSeconds: 10,
    trustedUserIds: [],
  },
  maintenance: { enabled: false, autoCreate: false, categoryName: "Maintenance", themeUrl: "" },
};

function mergeSettings(base: Record<string, any>, patch: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      result[key] &&
      typeof result[key] === "object" &&
      !Array.isArray(result[key])
    ) {
      result[key] = mergeSettings(result[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export async function getGuildSettings(botId: number, guildId: string): Promise<GuildFeatureSettings> {
  const rows = await db
    .select({ settings: botGuildSettingsTable.settings })
    .from(botGuildSettingsTable)
    .where(and(eq(botGuildSettingsTable.botId, botId), eq(botGuildSettingsTable.guildId, guildId)))
    .limit(1);
  return mergeSettings(defaultGuildFeatureSettings, (rows[0]?.settings ?? {}) as Record<string, any>) as GuildFeatureSettings;
}

export async function updateGuildSettings(
  botId: number,
  guildId: string,
  patch: Partial<GuildFeatureSettings>,
): Promise<GuildFeatureSettings> {
  const next = mergeSettings(await getGuildSettings(botId, guildId), patch as Record<string, any>);
  await db
    .insert(botGuildSettingsTable)
    .values({ botId, guildId, settings: next })
    .onConflictDoUpdate({
      target: [botGuildSettingsTable.botId, botGuildSettingsTable.guildId],
      set: { settings: next, updatedAt: new Date() },
    });
  return next as GuildFeatureSettings;
}
