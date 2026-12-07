import {
  Client,
  GatewayIntentBits,
  Events,
  Partials,
  type Message,
  ChannelType,
  PermissionFlagsBits,
  type GuildMember,
  type TextChannel,
  type User,
  type Role,
} from "discord.js";
import { logger } from "./logger";
import {
  generateOpenRouterReply,
  generateOpenRouterImage,
  type ConversationMessage,
} from "./openrouter";
import { db, botsTable, conversationHistoryTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import {
  findUserCommand,
  createUserCommand,
  extractAndStoreCommand,
  type UserCommand,
} from "./customCommands";
import {
  recallFacts,
  buildFactContext,
  extractAndRememberFact,
} from "./userFacts";
import {
  ADMIN_PERMISSIONS,
  slashCommands,
  registerSlashCommands,
  handleSlashCommand,
  mentionToId,
  roleMentionToId,
  parseDuration,
  parseNumber,
  channelFromName,
  roleFromName,
  memberFromMention,
} from "./discordCommands";
import { buildDiscordCommandRegistry } from "./commandRegistry";
import {
  handleFeatureButton,
  handleFeatureInteraction,
  handleFeatureModalSubmit,
  handleFeatureSelect,
  registerFeatureEvents,
} from "./discordFeatures";
import {
  handlePrefixedMessage,
  handleUltimateCommand,
  registerUltimateEvents,
} from "./ultimateFeatures";
import { handleMaintenanceCommand } from "./maintenance";
import { withBotCommandContext } from "./db";
import {
  sendTelegramMessage,
  sendTelegramPhoto,
  startTelegramTyping,
  startTelegramPolling,
  stopTelegramPolling,
  type TelegramMessage,
  type TelegramRuntime,
} from "./telegramBot";
import { randomUUID } from "node:crypto";

export type BotPlatform = "discord" | "telegram";

export type BotState =
  | "idle"
  | "connecting"
  | "online"
  | "error"
  | "stopped";

export type BotConfig = {
  platform: BotPlatform;
  discordToken?: string;
  discordClientId?: string;
  telegramToken?: string;
  openRouterApiKey: string;
  openRouterModel: string;
  systemPrompt: string;
  commandPrefix?: string;
};

export type BotRecord = {
  id: number;
  clerkUserId: string;
  name: string;
  platform: BotPlatform;
  botMode: "ai" | "commands" | "all";
  discordToken?: string | null;
  discordClientId?: string | null;
  telegramToken?: string | null;
  openRouterApiKey: string;
  openRouterModel: string;
  systemPrompt: string;
  commandPrefix?: string | null;
  maxHistory: number;
  isRunning: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type BotPublic = BotRecord & {
  status: BotState;
  username: string | null;
  guildCount: number | null;
  errorMessage: string | null;
  uptimeSeconds: number | null;
};

export type DiscordServerSummary = {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
};

export type DiscordMemberSummary = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isBot: boolean;
};

export type DiscordMemberDelivery = {
  memberId: string;
  username: string;
  displayName: string;
  status: "sent" | "failed";
  error: string | null;
};

export type DiscordServerMessageResult = {
  requested: number;
  sent: number;
  failed: number;
  results: DiscordMemberDelivery[];
};

export type DiscordServerMessageJobStatus = "queued" | "running" | "completed" | "failed";

export type DiscordServerMessageFailureSummary = {
  reason: string;
  count: number;
};

export type DiscordServerMessageJob = {
  jobId: string;
  requested: number;
  processed: number;
  sent: number;
  failed: number;
  remaining: number;
  percent: number;
  status: DiscordServerMessageJobStatus;
  results: DiscordMemberDelivery[];
  failureSummary: DiscordServerMessageFailureSummary[];
  error: string | null;
};

export type DiscordServerMessageJobStart = Pick<
  DiscordServerMessageJob,
  "jobId" | "requested" | "processed" | "sent" | "failed" | "remaining" | "percent" | "status"
>;

export class DiscordManagementError extends Error {
  constructor(
    public readonly statusCode: 404 | 409,
    message: string,
  ) {
    super(message);
    this.name = "DiscordManagementError";
  }
}

type BotRuntime = {
  record: BotRecord;
  client?: Client;
  telegramRuntime?: TelegramRuntime;
  config: BotConfig;
  onlineAt: Date | null;
  errorMessage: string | null;
  state: BotState;
};

// Active bot instances keyed by bot database id.
const activeBots = new Map<number, BotRuntime>();
const DEFAULT_MAX_HISTORY = 1000;
const discordMessageJobs = new Map<
  string,
  DiscordServerMessageJob & { clerkUserId: string; botId: number; guildId: string; createdAt: number }
>();
const activeDiscordMessageJobs = new Map<string, string>();
const DISCORD_DELIVERY_CONCURRENCY = 4;
const DISCORD_DELIVERY_MAX_RETRIES = 4;
const DISCORD_MESSAGE_JOB_TTL_MS = 60 * 60 * 1000;

function getDefaultCredentials(config: BotConfig): BotConfig {
  return {
    ...config,
    discordToken: config.discordToken?.trim() || process.env.DEFAULT_DISCORD_TOKEN || "",
    discordClientId: config.discordClientId?.trim() || process.env.DEFAULT_DISCORD_CLIENT_ID || "",
    telegramToken: config.telegramToken?.trim() || "",
  };
}

function makeDiscordClient(config: BotConfig): Client {
  return new Client({
    partials: [Partials.Channel],
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildPresences,
      GatewayIntentBits.GuildMessageTyping,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.DirectMessageReactions,
    ],
  });
}

async function loadHistory(
  botId: number,
  discordUserId: string,
  channelId: string,
): Promise<ConversationMessage[]> {
  try {
    const rows = await db
      .select()
      .from(conversationHistoryTable)
      .where(
        and(
          eq(conversationHistoryTable.botId, botId),
          eq(conversationHistoryTable.discordUserId, discordUserId),
          eq(conversationHistoryTable.channelId, channelId),
        ),
      )
      .limit(1);

    if (rows.length === 0) return [];
    return (rows[0].messages ?? []) as ConversationMessage[];
  } catch (err) {
    logger.error({ err, botId }, "Failed to load conversation history from DB");
    return [];
  }
}

async function saveHistory(
  botId: number,
  discordUserId: string,
  channelId: string,
  messages: ConversationMessage[],
): Promise<void> {
  try {
    await db
      .insert(conversationHistoryTable)
      .values({ botId, discordUserId, channelId, messages })
      .onConflictDoUpdate({
        target: [
          conversationHistoryTable.botId,
          conversationHistoryTable.discordUserId,
          conversationHistoryTable.channelId,
        ],
        set: { messages, updatedAt: new Date() },
      });
  } catch (err) {
    logger.error({ err, botId }, "Failed to save conversation history to DB");
  }
}

function buildRuntimeStatus(runtime?: BotRuntime): {
  status: BotState;
  username: string | null;
  guildCount: number | null;
  errorMessage: string | null;
  uptimeSeconds: number | null;
} {
  if (!runtime) {
    return {
      status: "idle",
      username: null,
      guildCount: null,
      errorMessage: null,
      uptimeSeconds: null,
    };
  }

  const uptimeSeconds = runtime.onlineAt
    ? Math.floor((Date.now() - runtime.onlineAt.getTime()) / 1000)
    : null;

  return {
    status: runtime.state,
    username: runtime.client?.user?.tag ?? runtime.telegramRuntime?.username ?? null,
    guildCount: runtime.client?.guilds.cache.size ?? null,
    errorMessage: runtime.errorMessage,
    uptimeSeconds,
  };
}

function getBotStatus(botId: number) {
  const runtime = activeBots.get(botId);
  return buildRuntimeStatus(runtime);
}

function requireDiscordClient(clerkUserId: string, botId: number): Client {
  const runtime = activeBots.get(botId);
  if (
    !runtime ||
    runtime.record.clerkUserId !== clerkUserId ||
    runtime.record.platform !== "discord" ||
    !runtime.client?.isReady()
  ) {
    throw new DiscordManagementError(
      409,
      "Start this Discord bot before viewing servers or messaging members.",
    );
  }

  return runtime.client;
}

function requireDiscordGuild(
  client: Client,
  guildId: string,
): NonNullable<ReturnType<Client["guilds"]["cache"]["get"]>> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    throw new DiscordManagementError(
      404,
      "That server is not available through this Discord bot.",
    );
  }
  return guild;
}

async function getDiscordGuildMembers(
  guild: NonNullable<ReturnType<Client["guilds"]["cache"]["get"]>>,
  botId: number,
  guildId: string,
) {
  const cachedMembers = guild.members.cache;
  if (cachedMembers.size >= guild.memberCount) {
    return cachedMembers;
  }

  try {
    return await guild.members.fetch();
  } catch (err) {
    logger.warn(
      { err, botId, guildId, cachedMemberCount: cachedMembers.size, guildMemberCount: guild.memberCount },
      "Could not fetch the full Discord member directory",
    );
    if (cachedMembers.size === 0) {
      throw new DiscordManagementError(
        409,
        "Discord could not load this server's members. Enable the Server Members Intent and try again.",
      );
    }
    return cachedMembers;
  }
}

export async function listDiscordServers(
  clerkUserId: string,
  botId: number,
): Promise<DiscordServerSummary[]> {
  const client = requireDiscordClient(clerkUserId, botId);

  return [...client.guilds.cache.values()]
    .map((guild) => ({
      id: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ size: 128 }),
      memberCount: guild.memberCount,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listDiscordServerMembers(
  clerkUserId: string,
  botId: number,
  guildId: string,
): Promise<DiscordMemberSummary[]> {
  const client = requireDiscordClient(clerkUserId, botId);
  const guild = requireDiscordGuild(client, guildId);
  const members = await getDiscordGuildMembers(guild, botId, guildId);

  return [...members.values()]
    .map((member) => ({
      id: member.id,
      username: member.user.username,
      displayName: member.displayName || member.user.globalName || member.user.username,
      avatarUrl: member.displayAvatarURL({ extension: "png", size: 128 }),
      isBot: member.user.bot,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function getDiscordDeliveryError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const errorCode = getDiscordErrorCode(err);
  if (errorCode === 50007 || /cannot send messages to this user/i.test(message)) {
    return "Discord rejected this DM because this user does not accept direct messages (50007).";
  }
  if (errorCode === 340002 || /sending DMs has been limited for the user/i.test(message)) {
    return "Discord has limited direct messages to this user (340002).";
  }
  if (errorCode === 50013 || /missing permissions/i.test(message)) {
    return "Discord denied the direct message because of missing permissions (50013).";
  }
  if (getDiscordErrorDetails(err).status === 429 || /rate.?limit|429/i.test(message)) {
    return "Discord rate-limited this DM after the retry window expired (429).";
  }
  return `Discord could not deliver the direct message${errorCode ? ` (${errorCode})` : ""}.`;
}

function getDiscordErrorCode(err: unknown): number | string | null {
  if (!err || typeof err !== "object") return null;
  const error = err as {
    code?: unknown;
    rawError?: { code?: unknown };
  };
  if (typeof error.code === "number" || typeof error.code === "string") return error.code;
  if (typeof error.rawError?.code === "number" || typeof error.rawError?.code === "string") {
    return error.rawError.code;
  }
  return null;
}

function getDiscordErrorDetails(err: unknown): {
  status: number | null;
  retryAfterMs: number | null;
} {
  if (!err || typeof err !== "object") {
    return { status: null, retryAfterMs: null };
  }

  const error = err as {
    status?: unknown;
    retryAfter?: unknown;
    rawError?: { retry_after?: unknown };
  };
  const status = typeof error.status === "number" ? error.status : null;
  const rawRetryAfter =
    typeof error.rawError?.retry_after === "number" ? error.rawError.retry_after * 1000 : null;
  const retryAfterMs =
    typeof error.retryAfter === "number"
      ? error.retryAfter
      : rawRetryAfter;

  return { status, retryAfterMs };
}

function isRetryableDiscordDeliveryError(err: unknown): boolean {
  const { status } = getDiscordErrorDetails(err);
  if (status === 429 || (status !== null && status >= 500)) return true;
  const message = err instanceof Error ? err.message : String(err);
  return /rate.?limit|429|econnreset|etimedout|socket hang up|fetch failed/i.test(message);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function recordDiscordDeliveryFailure(
  job: DiscordServerMessageJob,
  reason: string,
): void {
  const existing = job.failureSummary.find((entry) => entry.reason === reason);
  if (existing) {
    existing.count += 1;
  } else {
    job.failureSummary.push({ reason, count: 1 });
  }
  job.failureSummary.sort((a, b) => b.count - a.count);
}

async function sendDiscordMemberWithRetry(
  member: GuildMember,
  content: string,
): Promise<{ sent: true } | { sent: false; error: string }> {
  for (let attempt = 0; attempt <= DISCORD_DELIVERY_MAX_RETRIES; attempt += 1) {
    try {
      await member.user.send(content);
      return { sent: true };
    } catch (err) {
      if (attempt >= DISCORD_DELIVERY_MAX_RETRIES || !isRetryableDiscordDeliveryError(err)) {
        return { sent: false, error: getDiscordDeliveryError(err) };
      }

      const { retryAfterMs } = getDiscordErrorDetails(err);
      const backoffMs = retryAfterMs ?? Math.min(1_000 * 2 ** attempt, 15_000);
      await sleep(Math.min(Math.max(backoffMs, 250), 60_000));
    }
  }

  return { sent: false, error: "Discord could not deliver the direct message." };
}

function toDiscordServerMessageJobStart(job: DiscordServerMessageJob): DiscordServerMessageJobStart {
  return {
    jobId: job.jobId,
    requested: job.requested,
    processed: job.processed,
    sent: job.sent,
    failed: job.failed,
    remaining: job.remaining,
    percent: job.percent,
    status: job.status,
  };
}

function cleanupDiscordMessageJobs(): void {
  const cutoff = Date.now() - DISCORD_MESSAGE_JOB_TTL_MS;
  for (const [jobId, job] of discordMessageJobs) {
    if (job.createdAt < cutoff && activeDiscordMessageJobs.get(`${job.botId}:${job.guildId}`) !== jobId) {
      discordMessageJobs.delete(jobId);
    }
  }
}

async function runDiscordServerMessageJob(
  job: DiscordServerMessageJob & { clerkUserId: string; botId: number; guildId: string; createdAt: number },
  input: {
    memberIds: string[];
    content: string;
  },
): Promise<void> {
  const activeKey = `${job.botId}:${job.guildId}`;
  job.status = "running";

  try {
    const client = requireDiscordClient(job.clerkUserId, job.botId);
    const guild = requireDiscordGuild(client, job.guildId);
    const members = await getDiscordGuildMembers(guild, job.botId, job.guildId);
    const uniqueMemberIds = [...new Set(input.memberIds)];
    const results = new Array<DiscordMemberDelivery>(uniqueMemberIds.length);
    let nextIndex = 0;

    const deliverNext = async (): Promise<void> => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= uniqueMemberIds.length) return;

        const memberId = uniqueMemberIds[index];
        const member = members.get(memberId);
        if (!member) {
          results[index] = {
            memberId,
            username: "Unknown member",
            displayName: "Unknown member",
            status: "failed",
            error: "This user is not a member of the selected server.",
          };
          job.failed += 1;
          recordDiscordDeliveryFailure(job, "This user is not a member of the selected server.");
          job.processed += 1;
          job.remaining = job.requested - job.processed;
          job.percent = Math.round((job.processed / job.requested) * 100);
          continue;
        }

        const memberDetails = {
          memberId: member.id,
          username: member.user.username,
          displayName: member.displayName || member.user.globalName || member.user.username,
        };

        if (member.user.bot) {
          results[index] = {
            ...memberDetails,
            status: "failed",
            error: "Bot accounts are not eligible for this message.",
          };
          job.failed += 1;
          recordDiscordDeliveryFailure(job, "Bot accounts are not eligible for this message.");
          job.processed += 1;
          job.remaining = job.requested - job.processed;
          job.percent = Math.round((job.processed / job.requested) * 100);
          continue;
        }

        const delivery = await sendDiscordMemberWithRetry(member, input.content);
        results[index] = delivery.sent
          ? { ...memberDetails, status: "sent", error: null }
          : { ...memberDetails, status: "failed", error: delivery.error };
        if (delivery.sent) job.sent += 1;
        else {
          job.failed += 1;
          recordDiscordDeliveryFailure(job, delivery.error);
        }
        job.processed += 1;
        job.remaining = job.requested - job.processed;
        job.percent = Math.round((job.processed / job.requested) * 100);
      }
    };

    const workerCount = Math.min(DISCORD_DELIVERY_CONCURRENCY, uniqueMemberIds.length);
    await Promise.all(Array.from({ length: workerCount }, () => deliverNext()));

    job.results = results;
    job.status = "completed";
    job.remaining = 0;
    job.percent = 100;
    logger.info(
      {
        botId: job.botId,
        guildId: job.guildId,
        requested: job.requested,
        sent: job.sent,
        failed: job.failed,
        failureSummary: job.failureSummary,
      },
      "Discord member DM job completed",
    );
  } catch (err) {
    job.status = "failed";
    job.error = err instanceof Error ? err.message : "Discord could not complete this message job.";
    job.remaining = Math.max(job.requested - job.processed, 0);
    logger.error({ err, botId: job.botId, guildId: job.guildId, jobId: job.jobId }, "Discord member DM job failed");
  } finally {
    if (activeDiscordMessageJobs.get(activeKey) === job.jobId) {
      activeDiscordMessageJobs.delete(activeKey);
    }
    cleanupDiscordMessageJobs();
  }
}

export async function startDiscordServerMessageJob(
  clerkUserId: string,
  botId: number,
  guildId: string,
  input: {
    memberIds: string[];
    content: string;
    acknowledged: boolean;
  },
): Promise<DiscordServerMessageJobStart> {
  if (!input.acknowledged) {
    throw new Error(
      "Please confirm that recipients expect this message and that it will not be used for spam.",
    );
  }
  if (input.memberIds.length < 1) {
    throw new Error("Select at least one member.");
  }

  const content = input.content.trim();
  if (!content || content.length > 2000) {
    throw new Error("Message must be between 1 and 2000 characters.");
  }

  const uniqueMemberIds = [...new Set(input.memberIds)];
  requireDiscordClient(clerkUserId, botId);
  const activeKey = `${botId}:${guildId}`;
  if (activeDiscordMessageJobs.has(activeKey)) {
    throw new DiscordManagementError(409, "Another announcement is already being delivered to this server.");
  }

  const job: DiscordServerMessageJob & {
    clerkUserId: string;
    botId: number;
    guildId: string;
    createdAt: number;
  } = {
    jobId: randomUUID(),
    requested: uniqueMemberIds.length,
    processed: 0,
    sent: 0,
    failed: 0,
    remaining: uniqueMemberIds.length,
    percent: 0,
    status: "queued",
    results: [],
    failureSummary: [],
    error: null,
    clerkUserId,
    botId,
    guildId,
    createdAt: Date.now(),
  };

  discordMessageJobs.set(job.jobId, job);
  activeDiscordMessageJobs.set(activeKey, job.jobId);
  void runDiscordServerMessageJob(job, { memberIds: uniqueMemberIds, content });

  return toDiscordServerMessageJobStart(job);
}

export function getDiscordServerMessageJob(
  clerkUserId: string,
  botId: number,
  guildId: string,
  jobId: string,
): DiscordServerMessageJob | null {
  const job = discordMessageJobs.get(jobId);
  if (!job || job.clerkUserId !== clerkUserId || job.botId !== botId || job.guildId !== guildId) {
    return null;
  }

  return {
    jobId: job.jobId,
    requested: job.requested,
    processed: job.processed,
    sent: job.sent,
    failed: job.failed,
    remaining: job.remaining,
    percent: job.percent,
    status: job.status,
    results: job.status === "completed" ? job.results : [],
    failureSummary: job.failureSummary,
    error: job.error,
  };
}

type DiscordPublicIdentity = {
  displayName: string;
  username: string;
  userTag: string;
  userId: string;
  avatarUrl: string;
  accountCreatedAt: number;
  serverNickname: string | null;
  serverJoinedAt: number | null;
};

function getDiscordPublicIdentity(message: Message): DiscordPublicIdentity {
  const author = message.author;
  const member = message.member;

  return {
    displayName: member?.displayName || author.globalName || author.username,
    username: author.username,
    userTag: author.tag,
    userId: author.id,
    avatarUrl: author.displayAvatarURL({ extension: "png", size: 128 }),
    accountCreatedAt: author.createdTimestamp,
    serverNickname: member?.nickname ?? null,
    serverJoinedAt: member?.joinedTimestamp ?? null,
  };
}

function isIdentityQuestion(prompt: string): boolean {
  const normalized = prompt
    .toLowerCase()
    .trim()
    .replace(/[?!.,،。]+$/g, "")
    .replace(/\s+/g, " ");

  return /^(who am i|who is me|what is my (?:discord )?(?:name|username)|what(?:'s| is) my (?:discord )?(?:name|username)|my (?:discord )?(?:name|username)|কে আমি|আমার নাম কী|আমার নাম কি|আমার ইউজারনেম কী|আমার ইউজারনেম কি|আমাকে চিনো)$/.test(
    normalized,
  );
}

function isKnownFactsQuestion(prompt: string): boolean {
  const normalized = prompt
    .toLowerCase()
    .trim()
    .replace(/[?!.,،。]+$/g, "")
    .replace(/\s+/g, " ");

  return /^(what do you know about me|what do you remember about me|what information do you have about me|আমার সম্পর্কে কী জানো|আমার সম্পর্কে কি জানো|আমার ব্যাপারে কী জানো|আমার ব্যাপারে কি জানো|আমার বিষয়ে কী জানো|আমার বিষয়ে কি জানো)$/.test(
    normalized,
  );
}

function isImageGenerationRequest(prompt: string): boolean {
  const normalized = prompt.toLowerCase().replace(/\s+/g, " ").trim();

  return /(?:\b(?:generate|create|make|draw|paint|render)\b.{0,80}\b(?:image|picture|photo|art|illustration)\b|\b(?:image|picture|photo|art|illustration)\b.{0,80}\b(?:generate|create|make|draw|paint|render)\b|(?:ছবি|ইমেজ|ফটো).{0,80}(?:বানাও|বানিয়ে দাও|তৈরি করো|তৈরি কর|জেনারেট করো|দাও)|(?:বানাও|বানিয়ে দাও|তৈরি করো|তৈরি কর|জেনারেট করো|আঁকো).{0,80}(?:ছবি|ইমেজ|ফটো))/i.test(
    normalized,
  );
}

function imageFileExtension(mediaType: string): string {
  if (mediaType.includes("jpeg") || mediaType.includes("jpg")) return "jpg";
  if (mediaType.includes("webp")) return "webp";
  if (mediaType.includes("svg")) return "svg";
  return "png";
}

async function safeReply(message: Message, content: string) {
  try {
    return await message.reply(content);
  } catch (err) {
    logger.warn(
      { err, messageId: message.id, channelId: message.channelId },
      "Could not reply to Discord message",
    );
    return null;
  }
}

function startDiscordTyping(message: Message): () => void {
  let stopped = false;
  let interval: ReturnType<typeof setInterval> | undefined;

  const sendTypingIndicator = async () => {
    const channel = message.channel;
    if (
      stopped ||
      !channel.isTextBased() ||
      !("sendTyping" in channel) ||
      typeof channel.sendTyping !== "function"
    ) {
      return;
    }

    try {
      await channel.sendTyping();
    } catch (err) {
      logger.debug(
        { err, messageId: message.id, channelId: message.channelId },
        "Could not send Discord typing indicator",
      );
    }
  };

  void sendTypingIndicator();
  interval = setInterval(() => void sendTypingIndicator(), 8000);

  return () => {
    stopped = true;
    if (interval) clearInterval(interval);
  };
}

function getImageGenerationErrorMessage(err: unknown): string {
  const errorMessage = err instanceof Error ? err.message : String(err);

  if (errorMessage.includes("returned 402") || /insufficient credits/i.test(errorMessage)) {
    return "Image generate kora jacche na karon ei OpenRouter account-e image generation credit nei. OpenRouter account-e credits add kore abar try korun: https://openrouter.ai/settings/credits";
  }

  if (errorMessage.includes("returned 401") || errorMessage.includes("returned 403")) {
    return "Image generate kora jacche na karon OpenRouter API key-te image model access nei. API key/account settings check kore abar try korun.";
  }

  return "I couldn't generate that image right now. Please check this bot's OpenRouter key and image-model access, then try again.";
}

function formatIdentityReply(identity: DiscordPublicIdentity): string {
  const lines = [
    `আপনি **${identity.displayName}**।`,
    `আপনার Discord username: \`${identity.username}\``,
  ];

  if (identity.serverNickname && identity.serverNickname !== identity.displayName) {
    lines.push(`এই server-এ আপনার nickname: **${identity.serverNickname}**`);
  }

  return lines.join("\n");
}

function formatKnownFactsReply(
  identity: DiscordPublicIdentity,
  facts: { factKey: string; factValue: string }[],
): string {
  const lines = [
    "আমি আপনার Discord-এর প্রকাশ্য profile থেকে এগুলো দেখতে পারি:",
    `- Display name: **${identity.displayName}**`,
    `- Username: \`${identity.username}\``,
    `- Discord tag: \`${identity.userTag}\``,
    `- User ID: \`${identity.userId}\``,
    `- Account created: <t:${Math.floor(identity.accountCreatedAt / 1000)}:D>`,
    `- Avatar: ${identity.avatarUrl}`,
  ];

  if (identity.serverNickname) {
    lines.push(`- এই server-এর nickname: **${identity.serverNickname}**`);
  }

  if (identity.serverJoinedAt) {
    lines.push(
      `- এই server-এ যোগ দিয়েছেন: <t:${Math.floor(identity.serverJoinedAt / 1000)}:D>`,
    );
  }

  if (facts.length > 0) {
    lines.push("", "আপনি আগে আমাকে মনে রাখতে বলেছেন:");
    for (const fact of facts) {
      lines.push(`- ${fact.factKey}: ${fact.factValue}`);
    }
  } else {
    lines.push(
      "",
      "আপনি নিজে মনে রাখতে বলা কোনো অতিরিক্ত তথ্য এখনো সংরক্ষিত নেই।",
    );
  }

  lines.push(
    "",
    "আমি Discord-এর বাইরে থাকা private তথ্য দেখতে বা অনুমান করতে পারি না।",
  );
  return lines.join("\n");
}

function buildPublicIdentityContext(identity: DiscordPublicIdentity): string {
  return [
    "",
    "Public Discord identity for the current user:",
    `- Display name: ${identity.displayName}`,
    `- Username: ${identity.username}`,
    `- User ID: ${identity.userId}`,
    identity.serverNickname
      ? `- Server nickname: ${identity.serverNickname}`
      : "",
    "Only use these details when relevant. Do not claim access to private information or information not listed here.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function getInviteUrl(clientId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot%20applications.commands&permissions=${ADMIN_PERMISSIONS}`;
}

export async function getUserBots(clerkUserId: string): Promise<BotPublic[]> {
  const rows = await db
    .select()
    .from(botsTable)
    .where(eq(botsTable.clerkUserId, clerkUserId));

  return rows.map((row) => {
    const status = getBotStatus(row.id);
    return {
      ...row,
      platform: row.platform as BotPlatform,
      ...status,
    };
  });
}

export async function getBotById(
  clerkUserId: string,
  botId: number,
): Promise<BotPublic | null> {
  const rows = await db
    .select()
    .from(botsTable)
    .where(and(eq(botsTable.id, botId), eq(botsTable.clerkUserId, clerkUserId)))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  const status = getBotStatus(row.id);
  return { ...row, platform: row.platform as BotPlatform, ...status };
}

export type BotCreateInput = Omit<BotRecord, "id" | "clerkUserId" | "createdAt" | "updatedAt" | "maxHistory" | "isRunning"> &
  Partial<Pick<BotRecord, "maxHistory" | "isRunning">>;

export async function createBot(
  clerkUserId: string,
  input: BotCreateInput,
): Promise<BotPublic> {
  const rows = await db
    .insert(botsTable)
    .values({ clerkUserId, ...input })
    .returning();

  const row = rows[0];
  return { ...row, platform: row.platform as BotPlatform, status: "idle", username: null, guildCount: null, errorMessage: null, uptimeSeconds: null };
}

export async function updateBot(
  clerkUserId: string,
  botId: number,
  input: Partial<Omit<BotRecord, "id" | "clerkUserId" | "createdAt" | "updatedAt">>,
): Promise<BotPublic | null> {
  const existing = await getBotById(clerkUserId, botId);
  if (!existing) return null;

  // If the bot is running, we don't allow live config changes; stop it first.
  if (activeBots.has(botId)) {
    await stopBot(clerkUserId, botId);
  }

  const rows = await db
    .update(botsTable)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(botsTable.id, botId), eq(botsTable.clerkUserId, clerkUserId)))
    .returning();

  const row = rows[0];
  return { ...row, platform: row.platform as BotPlatform, status: "idle", username: null, guildCount: null, errorMessage: null, uptimeSeconds: null };
}

export async function deleteBot(
  clerkUserId: string,
  botId: number,
): Promise<boolean> {
  const existing = await getBotById(clerkUserId, botId);
  if (!existing) return false;

  await stopBot(clerkUserId, botId);

  await db
    .delete(botsTable)
    .where(and(eq(botsTable.id, botId), eq(botsTable.clerkUserId, clerkUserId)));

  return true;
}

function telegramDisplayName(message: TelegramMessage): string {
  const user = message.from;
  if (!user) return "Telegram user";
  return [user.first_name, user.last_name].filter(Boolean).join(" ");
}

function telegramIdentityReply(message: TelegramMessage): string {
  const user = message.from;
  if (!user) return "I couldn't identify the Telegram user for this message.";

  const displayName = telegramDisplayName(message);
  const lines = [`আপনি **${displayName}**।`];
  if (user.username) {
    lines.push(`আপনার Telegram username: \`@${user.username}\``);
  } else {
    lines.push("আপনার কোনো public Telegram username সেট করা নেই।");
  }
  lines.push(`আপনার Telegram user ID: \`${user.id}\``);
  return lines.join("\n");
}

function telegramIdentityContext(message: TelegramMessage): string {
  const user = message.from;
  if (!user) return "";

  return [
    "",
    "Public Telegram identity for the current user:",
    `- Display name: ${telegramDisplayName(message)}`,
    user.username ? `- Username: @${user.username}` : "",
    `- User ID: ${user.id}`,
    "Only use these details when relevant. Do not claim access to private information.",
  ]
    .filter(Boolean)
    .join("\n");
}

function shouldHandleTelegramMessage(
  message: TelegramMessage,
  botUsername: string,
): boolean {
  if (message.chat.type === "private") return true;

  const text = message.text || "";
  const mention = new RegExp(`@${botUsername}\\b`, "i").test(text);
  const isReplyToBot = message.reply_to_message?.from?.username?.toLowerCase() === botUsername.toLowerCase();
  return mention || isReplyToBot;
}

async function handleTelegramMessage(
  botId: number,
  config: BotConfig,
  message: TelegramMessage,
  telegramRuntime: TelegramRuntime,
): Promise<void> {
  if (!message.from || message.from.is_bot || !message.text) return;
  if (!shouldHandleTelegramMessage(message, telegramRuntime.username)) return;

  let userPrompt = message.text.replace(
    new RegExp(`@${telegramRuntime.username}\\b`, "gi"),
    "",
  ).trim();
  if (!userPrompt) return;

  const stopTyping = startTelegramTyping(telegramRuntime, message.chat.id);
  const userId = String(message.from.id);
  const channelId = String(message.chat.id);

  try {
    if (isIdentityQuestion(userPrompt)) {
      await sendTelegramMessage(telegramRuntime, message.chat.id, telegramIdentityReply(message));
      return;
    }

    if (isKnownFactsQuestion(userPrompt)) {
      const knownFacts = await recallFacts(botId, userId);
      const lines = [
        "আমি আপনার Telegram-এর public profile এবং আপনি নিজে save করতে বলা তথ্যই জানি:",
        `- Display name: **${telegramDisplayName(message)}**`,
        message.from.username ? `- Username: \`@${message.from.username}\`` : "",
        `- User ID: \`${message.from.id}\``,
      ].filter(Boolean);

      if (knownFacts.length > 0) {
        lines.push("", "আপনি আগে আমাকে মনে রাখতে বলেছেন:");
        lines.push(...knownFacts.map((fact) => `- ${fact.factKey}: ${fact.factValue}`));
      } else {
        lines.push("", "আপনি নিজে মনে রাখতে বলা কোনো অতিরিক্ত তথ্য এখনো সংরক্ষিত নেই।");
      }
      lines.push("", "আমি private Telegram information দেখতে বা অনুমান করতে পারি না।");
      await sendTelegramMessage(telegramRuntime, message.chat.id, lines.join("\n"));
      return;
    }

    const extractedCommand = await extractAndStoreCommand(botId, userId, userPrompt);
    if (extractedCommand) {
      await sendTelegramMessage(
        telegramRuntime,
        message.chat.id,
        `Got it ${telegramDisplayName(message)}. I'll respond to "${extractedCommand.trigger}" with:\n${extractedCommand.response}`,
      );
      return;
    }

    if (isImageGenerationRequest(userPrompt)) {
      await sendTelegramMessage(
        telegramRuntime,
        message.chat.id,
        "I’m generating that image now. This may take a little while.",
      );

      try {
        const generatedImage = await generateOpenRouterImage(
          config.openRouterApiKey,
          `Create one image based on this Telegram user request. Return the image itself, not a text answer:\n${userPrompt}`,
          config.openRouterModel,
        );
        await sendTelegramPhoto(
          telegramRuntime,
          message.chat.id,
          generatedImage.buffer,
          generatedImage.mediaType,
          `Generated image using ${generatedImage.model}.`,
        );
      } catch (err) {
        logger.error({ err, botId }, "Failed to generate image for Telegram message");
        await sendTelegramMessage(
          telegramRuntime,
          message.chat.id,
          getImageGenerationErrorMessage(err),
        );
      }
      return;
    }

    const extractedFact = extractAndRememberFact(botId, userId, userPrompt);
    if (extractedFact) {
      await sendTelegramMessage(
        telegramRuntime,
        message.chat.id,
        `Noted: ${extractedFact.factKey} = ${extractedFact.factValue}`,
      );
      return;
    }

    const customCommand = await findUserCommand(botId, userId, userPrompt.toLowerCase().trim());
    if (customCommand) {
      await sendTelegramMessage(telegramRuntime, message.chat.id, customCommand.response);
      return;
    }

    const history = await loadHistory(botId, userId, channelId);
    history.push({ role: "user", content: userPrompt });
    const maxHistory = 1000;
    while (history.length > maxHistory) history.shift();

    const facts = await recallFacts(botId, userId);
    const enhancedSystemPrompt = `${config.systemPrompt}${buildFactContext(facts)}${telegramIdentityContext(message)}

You are an advanced Telegram assistant. Reply directly and helpfully. Do not claim access to private information.`.trim();

    try {
      const reply = await generateOpenRouterReply(
        config.openRouterApiKey,
        config.openRouterModel,
        enhancedSystemPrompt,
        history,
      );
      history.push({ role: "assistant", content: reply });
      await saveHistory(botId, userId, channelId, history);
      await sendTelegramMessage(telegramRuntime, message.chat.id, reply.slice(0, 4096));
    } catch (err) {
      logger.error({ err, botId }, "Failed to generate reply for Telegram message");
      history.pop();
      await saveHistory(botId, userId, channelId, history);
      await sendTelegramMessage(
        telegramRuntime,
        message.chat.id,
        "Sorry, I couldn't process that message right now. Please try again.",
      );
    }
  } finally {
    stopTyping();
  }
}

async function startTelegramBot(
  clerkUserId: string,
  botId: number,
  record: BotRecord,
): Promise<{ status: BotState; errorMessage?: string }> {
  const config = getDefaultCredentials({
    platform: "telegram",
    telegramToken: record.telegramToken ?? undefined,
    discordToken: undefined,
    discordClientId: undefined,
    openRouterApiKey: record.openRouterApiKey,
    openRouterModel: record.openRouterModel,
    systemPrompt: record.systemPrompt,
    commandPrefix: record.commandPrefix ?? undefined,
  });

  if (!config.telegramToken) {
    return {
      status: "error",
      errorMessage: "Telegram bot token is required. Create one with @BotFather.",
    };
  }

  const runtime: BotRuntime = {
    record,
    config,
    onlineAt: null,
    errorMessage: null,
    state: "connecting",
  };
  activeBots.set(botId, runtime);

  try {
    const telegramRuntime = await startTelegramPolling(
      botId,
      config.telegramToken,
      (message, pollingRuntime) =>
        handleTelegramMessage(botId, config, message, pollingRuntime),
    );
    runtime.telegramRuntime = telegramRuntime;
    runtime.onlineAt = new Date();
    runtime.state = "online";
    await db
      .update(botsTable)
      .set({ isRunning: true, updatedAt: new Date() })
      .where(eq(botsTable.id, botId));
    logger.info(
      { botId, username: telegramRuntime.username },
      "Telegram bot is online",
    );
    return { status: "online" };
  } catch (err) {
    logger.error({ err, botId }, "Telegram bot failed to start");
    runtime.state = "error";
    runtime.errorMessage =
      err instanceof Error ? err.message : "Telegram bot failed to start";
    return { status: "error", errorMessage: runtime.errorMessage };
  }
}

export async function startBot(
  clerkUserId: string,
  botId: number,
): Promise<{ status: BotState; errorMessage?: string }> {
  // Load the bot record from DB, verifying ownership.
  const rows = await db
    .select()
    .from(botsTable)
    .where(and(eq(botsTable.id, botId), eq(botsTable.clerkUserId, clerkUserId)))
    .limit(1);

  if (rows.length === 0) {
    return { status: "error", errorMessage: "Bot not found" };
  }

  const record = rows[0] as BotRecord;

  // Stop any existing instance for this bot.
  await stopBot(clerkUserId, botId);

  if (record.platform === "telegram") {
    return startTelegramBot(clerkUserId, botId, record);
  }

  const config: BotConfig = {
    platform: "discord",
    discordToken: record.discordToken ?? undefined,
    discordClientId: record.discordClientId ?? undefined,
    telegramToken: undefined,
    openRouterApiKey: record.openRouterApiKey,
    openRouterModel: record.openRouterModel,
    systemPrompt: record.systemPrompt,
    commandPrefix: record.commandPrefix ?? undefined,
  };

  const resolvedConfig = getDefaultCredentials(config);

  const client = makeDiscordClient(resolvedConfig);

  const runtime: BotRuntime = {
    record,
    client,
    config: resolvedConfig,
    onlineAt: null,
    errorMessage: null,
    state: "connecting",
  };

  activeBots.set(botId, runtime);
  const commandPayloads = buildDiscordCommandRegistry(runtime.record.botMode);
  const commandContext = { botId, botName: runtime.record.name };
  const existingCommandNames = new Set(slashCommands.map((command) => command.name));

  registerFeatureEvents(client, botId);
  registerUltimateEvents(client, botId, runtime.record.botMode);

  client.once(Events.ClientReady, async () => {
    logger.info({ username: client.user?.tag, botId }, "Discord bot is online");
    runtime.onlineAt = new Date();

    // Register slash commands in every guild the bot is in.
    for (const guild of client.guilds.cache.values()) {
      try {
        await registerSlashCommands(client, guild.id, commandPayloads);
      } catch (err) {
        logger.error({ err, guildId: guild.id }, "Failed to register slash commands for guild");
      }
    }
  });

  client.on(Events.GuildCreate, async (guild) => {
    try {
      await registerSlashCommands(client, guild.id, commandPayloads);
    } catch (err) {
      logger.error({ err, guildId: guild.id }, "Failed to register slash commands for new guild");
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    await withBotCommandContext(commandContext, async () => {
      try {
        if (interaction.isChatInputCommand()) {
          if (runtime.record.botMode === "commands" && interaction.commandName === "ask") {
            await interaction.reply({ content: "AI chat is disabled for this commands-only bot.", ephemeral: true });
            return;
          }
          if (existingCommandNames.has(interaction.commandName)) {
            await handleSlashCommand(interaction);
            if (interaction.replied || interaction.deferred) return;
          }
          await interaction.deferReply({ ephemeral: true });
          const handled =
            await handleFeatureInteraction(interaction, botId) ||
            await handleMaintenanceCommand(interaction, botId) ||
            (runtime.record.botMode !== "commands"
              ? await handleUltimateCommand(interaction, botId, client.user?.displayAvatarURL())
              : interaction.commandName !== "ask" && await handleUltimateCommand(interaction, botId, client.user?.displayAvatarURL()));
          if (!handled) await interaction.editReply({ content: "This command is not available for this bot." });
          return;
        }

        if (interaction.isButton()) {
          const customId = interaction.customId;
          const opensModal =
            /^prefix-dashboard:manage:/.test(customId) ||
            /^setup-dashboard:(welcome|leave):message:/.test(customId) ||
            /^maintenance:category:/.test(customId) ||
            /^ticket-setup:(title|description|color|image|thumbnail|json):/.test(customId) ||
            /^embed:(title|description|url|color|image|thumbnail|json|author|footer|field|button|dropdown|nested):/.test(customId);
          if (!opensModal) await interaction.deferUpdate();
          const handled = await handleFeatureButton(interaction, botId);
          if (!handled && !interaction.replied) await interaction.editReply({ content: "This button is no longer active." });
          return;
        }

        if (interaction.isModalSubmit()) {
          await interaction.deferReply({ ephemeral: true });
          const handled = await handleFeatureModalSubmit(interaction, botId);
          if (!handled) await interaction.editReply({ content: "This form is no longer active." });
          return;
        }

        if (interaction.isStringSelectMenu() || interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu()) {
          await interaction.deferUpdate();
          const handled = await handleFeatureSelect(interaction, botId);
          if (!handled) await interaction.editReply({ content: "This selection is no longer active." });
        }
      } catch (error) {
        logger.error({ error, botId }, "Discord command interaction failed");
        const pending = interaction as any;
        if (pending.isRepliable?.()) {
          const response = { content: "The command failed. Please check the bot's permissions and try again.", ephemeral: true };
          if (pending.deferred) await pending.editReply(response).catch(() => undefined);
          else if (pending.replied) await pending.followUp(response).catch(() => undefined);
          else await pending.reply(response).catch(() => undefined);
        }
      }
    });
  });

  client.on(Events.MessageCreate, async (message: Message) => {
    if (message.author.bot) return;
    if (!client.user) return;

    if (runtime.record.botMode === "commands") {
      await withBotCommandContext(commandContext, () => handlePrefixedMessage(message, botId));
      return;
    }

    const isReplyToBot = message.mentions.repliedUser?.id === client.user.id;
    const isMentioned = message.mentions.has(client.user.id, { ignoreEveryone: true });
    const prefix = resolvedConfig.commandPrefix?.trim();
    const hasPrefix = prefix ? message.content.startsWith(prefix) : false;
    if (hasPrefix) {
      const handled = await withBotCommandContext(commandContext, () => handlePrefixedMessage(message, botId));
      if (handled) return;
    }

    const isDirectMessage = message.channel.isDMBased();
    if (!isDirectMessage && !isReplyToBot && !isMentioned && !hasPrefix) return;

    let userPrompt = message.content;
    if (hasPrefix && prefix) {
      userPrompt = message.content.slice(prefix.length).trim();
    }
    userPrompt = userPrompt.replace(/<@!?\d+>/g, "").trim();

    if (!userPrompt) return;

    const stopTyping = startDiscordTyping(message);

    try {
      const discordUserId = message.author.id;
      const channelId = message.channelId;
      const publicIdentity = getDiscordPublicIdentity(message);

    // Answer identity and profile questions from Discord data directly.
    // This avoids asking the model to guess details that Discord already knows.
      if (isIdentityQuestion(userPrompt)) {
        await safeReply(message, formatIdentityReply(publicIdentity));
        return;
      }

      if (isKnownFactsQuestion(userPrompt)) {
        const knownFacts = await recallFacts(botId, discordUserId);
        await safeReply(message, formatKnownFactsReply(publicIdentity, knownFacts));
        return;
      }

    // 1. Try to extract a new user-specific command from this message.
      const extractedCommand = await extractAndStoreCommand(botId, discordUserId, userPrompt);
      if (extractedCommand) {
        await safeReply(
          message,
          `Got it <@${discordUserId}>. I'll respond to "${extractedCommand.trigger}" with:\n${extractedCommand.response}`,
        );
        return;
      }

    // Image requests use the same OpenRouter API key as this bot, but go
    // through OpenRouter's dedicated image endpoint rather than chat completions.
      if (isImageGenerationRequest(userPrompt)) {
        const generationMessage = await safeReply(
          message,
          "I’m generating that image now. This may take a little while.",
        );
        if (!generationMessage) return;

        try {
          const generatedImage = await generateOpenRouterImage(
            resolvedConfig.openRouterApiKey,
            `Create one image based on this Discord user request. Return the image itself, not a text answer:\n${userPrompt}`,
            resolvedConfig.openRouterModel,
          );

          await generationMessage.edit({
            content: `Generated image using ${generatedImage.model}.`,
            files: [
              {
                attachment: generatedImage.buffer,
                name: `generated-image.${imageFileExtension(generatedImage.mediaType)}`,
              },
            ],
          });
        } catch (err) {
          logger.error({ err, botId }, "Failed to generate image for Discord message");
          try {
            await generationMessage.edit(getImageGenerationErrorMessage(err));
          } catch (editErr) {
            logger.warn(
              { editErr, botId, messageId: generationMessage.id },
              "Could not update image generation status message",
            );
          }
        }
        return;
      }

    // 2. Try to remember a fact about the user.
      const extractedFact = extractAndRememberFact(botId, discordUserId, userPrompt);
      if (extractedFact) {
        await safeReply(
          message,
          `Noted: ${extractedFact.factKey} = ${extractedFact.factValue}`,
        );
        return;
      }

    // 3. Check for a stored custom command (trigger must match and owner must be the sender).
      const lowerPrompt = userPrompt.toLowerCase().trim();
      const customCommand = await findUserCommand(botId, discordUserId, lowerPrompt);
      if (customCommand) {
        await safeReply(message, customCommand.response);
        return;
      }

    // 4. Try natural-language server management actions (owner/admin requests).
      const actionResult = await executeNaturalLanguageAction(message, userPrompt);
      if (actionResult) {
        await safeReply(message, actionResult);
        return;
      }

    // 5. Fall back to AI conversation with memory and user facts.
      const history = await loadHistory(botId, discordUserId, channelId);
      const isFirstMessageInChannel = history.length === 0;
      history.push({ role: "user", content: userPrompt });
      const maxHistory = runtime.record.maxHistory || DEFAULT_MAX_HISTORY;
      while (history.length > maxHistory) {
        history.shift();
      }

      const facts = await recallFacts(botId, discordUserId);
      const factContext = buildFactContext(facts);
      const greetingInstruction = isFirstMessageInChannel
        ? `This is the user's first message in this channel. Greet them briefly using "${publicIdentity.displayName}" when it feels natural, but do not repeat the greeting in later replies.`
        : "";
      const enhancedSystemPrompt = `${resolvedConfig.systemPrompt}\n\nYour configured bot name is ${JSON.stringify(runtime.record.name)}. Use this name when identifying yourself, without changing user-written content.${factContext}${buildPublicIdentityContext(publicIdentity)}\n\nYou are an advanced server assistant. You can perform server management tasks when asked by users with the right permissions. When a user asks you to manage the server (ban, kick, timeout, create/delete channels, create/delete roles, give/remove roles, create/delete threads, purge, slowmode, nicknames), use the available tools. If you cannot perform an action, explain why politely.\n${greetingInstruction}`.trim();

      try {
        const reply = await generateOpenRouterReply(
          resolvedConfig.openRouterApiKey,
          resolvedConfig.openRouterModel,
          enhancedSystemPrompt,
          history,
        );

        history.push({ role: "assistant", content: reply });
        await saveHistory(botId, discordUserId, channelId, history);

        await safeReply(message, reply.slice(0, 2000));
      } catch (err) {
        logger.error({ err, botId }, "Failed to generate reply for Discord message");
        history.pop();
        await saveHistory(botId, discordUserId, channelId, history);
        await safeReply(
          message,
          "Sorry, I couldn't process that message right now. Please try again.",
        );
      }
    } finally {
      stopTyping();
    }
  });

  try {
    await client.login(resolvedConfig.discordToken);
    runtime.state = "online";

    await db
      .update(botsTable)
      .set({ isRunning: true, updatedAt: new Date() })
      .where(eq(botsTable.id, botId));

    return { status: "online" };
  } catch (err) {
    logger.error({ err, botId }, "Discord bot failed to login");
    runtime.state = "error";

    let errorMessage = err instanceof Error ? err.message : "Discord login failed";

    if (errorMessage.includes("disallowed intents")) {
      errorMessage =
        "Discord rejected the bot's intents. Please enable all Privileged Gateway Intents (Message Content, Server Members, Guild Moderation) in the Discord Developer Portal (Bot > Privileged Gateway Intents) and try again.";
    }
    if (/invalid token|token invalid/i.test(errorMessage)) {
      errorMessage =
        "Discord rejected this bot token. Copy the current Bot Token from the Discord Developer Portal, update this bot's settings, and start it again.";
    }

    runtime.errorMessage = errorMessage;

    try {
      client.destroy();
    } catch (destroyErr) {
      logger.warn({ destroyErr, botId }, "Error while destroying Discord client");
    }

    return { status: "error", errorMessage: runtime.errorMessage };
  }
}

export async function stopBot(
  clerkUserId: string,
  botId: number,
): Promise<{ status: BotState }> {
  // Verify ownership before stopping, but continue even if DB row is gone
  // so a deleted bot can still be torn down.
  const runtime = activeBots.get(botId);
  if (!runtime) {
    return { status: "idle" };
  }

  // If the runtime record's clerkUserId doesn't match, refuse.
  if (runtime.record.clerkUserId !== clerkUserId) {
    return { status: "idle" };
  }

  activeBots.delete(botId);
  runtime.state = "stopped";

  try {
    if (runtime.telegramRuntime) {
      await stopTelegramPolling(runtime.telegramRuntime);
    }
    runtime.client?.destroy();
  } catch (err) {
    logger.warn({ err, botId }, "Error while stopping bot runtime");
  }

  try {
    await db
      .update(botsTable)
      .set({ isRunning: false, updatedAt: new Date() })
      .where(eq(botsTable.id, botId));
  } catch (dbErr) {
    logger.warn({ dbErr, botId }, "Failed to update isRunning flag on stop");
  }

  return { status: "stopped" };
}

export async function restoreRunningBots(): Promise<void> {
  try {
    const rows = await db
      .select()
      .from(botsTable)
      .where(eq(botsTable.isRunning, true));

    logger.info({ count: rows.length }, "Restoring running bots");

    for (const row of rows) {
      try {
        await startBot(row.clerkUserId, row.id);
      } catch (err) {
        logger.error({ err, botId: row.id }, "Failed to restore running bot");
      }
    }
  } catch (err) {
    logger.error({ err }, "Failed to query running bots for restore");
  }
}

// Natural-language action executor for server management.
async function executeNaturalLanguageAction(message: Message, prompt: string): Promise<string | null> {
  if (!message.guild) return null;
  const guild = message.guild;
  const me = guild.members.me;
  if (!me) return null;

  const lower = prompt.toLowerCase();

  // Helper to check if the bot has a permission and respond if not.
  const can = (perm: bigint) => me.permissions.has(perm);
  const needsAdmin = () => {
    if (!can(PermissionFlagsBits.Administrator)) {
      return "I need Administrator permission to do that. Please re-invite me with the link from the dashboard.";
    }
    return null;
  };

  // Ban user
  if (lower.match(/\b(ban)\b/)) {
    const target = prompt.match(/<@!?\d+>/)?.[0] || prompt.split(/\s+/).find((w) => w.length > 0 && !w.startsWith("!"));
    if (!target) return null;
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const member = await memberFromMention(guild, target);
    const reason = prompt.replace(/.*ban\s*/i, "").replace(/<@!?\d+>/g, "").trim() || "Banned by bot";
    if (member) {
      await member.ban({ reason, deleteMessageSeconds: 0 });
      return `Banned ${member.user.tag}.`;
    }
    const id = mentionToId(target) || target;
    await guild.bans.create(id, { reason, deleteMessageSeconds: 0 });
    return `Banned user ID ${id}.`;
  }

  // Unban user
  if (lower.match(/\b(unban)\b/)) {
    const id = prompt.match(/\d{17,20}/)?.[0];
    if (!id) return null;
    const adminError = needsAdmin();
    if (adminError) return adminError;
    await guild.bans.remove(id, "Unbanned by bot");
    return `Unbanned user ID ${id}.`;
  }

  // Kick user
  if (lower.match(/\b(kick)\b/)) {
    const target = prompt.match(/<@!?\d+>/)?.[0];
    if (!target) return null;
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const member = await memberFromMention(guild, target);
    if (!member) return "Could not find that member.";
    const reason = prompt.replace(/.*kick\s*/i, "").replace(/<@!?\d+>/g, "").trim() || "Kicked by bot";
    await member.kick(reason);
    return `Kicked ${member.user.tag}.`;
  }

  // Timeout / untimeout
  if (lower.match(/\b(timeout|mute)\b/)) {
    const target = prompt.match(/<@!?\d+>/)?.[0];
    if (!target) return null;
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const member = await memberFromMention(guild, target);
    if (!member) return "Could not find that member.";
    const duration = parseDuration(prompt) ?? 60 * 60_000; // default 1 hour
    const reason = prompt.replace(/.*timeout\s*/i, "").replace(/<@!?\d+>/g, "").replace(/\d+\s*(m|min|h|hour|d|day)s?/i, "").trim() || "Timed out by bot";
    await member.timeout(duration, reason);
    return `Timed out ${member.user.tag} for ${Math.round(duration / 60_000)} minutes.`;
  }
  if (lower.match(/\b(untimeout|unmute)\b/)) {
    const target = prompt.match(/<@!?\d+>/)?.[0];
    if (!target) return null;
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const member = await memberFromMention(guild, target);
    if (!member) return "Could not find that member.";
    await member.timeout(null);
    return `Removed timeout from ${member.user.tag}.`;
  }

  // Purge
  if (lower.match(/\b(purge|clear|delete messages)\b/)) {
    const amount = parseNumber(prompt) ?? 10;
    if (!can(PermissionFlagsBits.ManageMessages)) {
      return "I need Manage Messages permission to purge.";
    }
    const channel = message.channel;
    if (!channel.isTextBased()) return "Can only purge in text channels.";
    const messages = await channel.messages.fetch({ limit: Math.min(100, Math.max(1, amount)) });
    await (channel as TextChannel).bulkDelete(messages, true);
    return `Cleared ${messages.size} messages.`;
  }

  // Create channel
  const createChannelMatch = prompt.match(/create\s+(?:a\s+)?(?:new\s+)?(text|voice|forum|category|announcement)?\s*channel\s+(?:called\s+|named\s+)?["']?([^"']+)["']?/i);
  if (createChannelMatch || lower.match(/create\s+channel\s/)) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    let type = createChannelMatch?.[1] || "text";
    const name = createChannelMatch?.[2] || prompt.replace(/create\s+channel\s*/i, "").replace(/["']/g, "").trim();
    if (!name) return null;
    const channelType =
      type === "voice" ? ChannelType.GuildVoice :
      type === "forum" ? ChannelType.GuildForum :
      type === "category" ? ChannelType.GuildCategory :
      type === "announcement" ? ChannelType.GuildAnnouncement :
      ChannelType.GuildText;
    const channel = await guild.channels.create({ name, type: channelType });
    return `Created channel ${channel.name}.`;
  }

  // Delete channel
  const deleteChannelMatch = prompt.match(/delete\s+(?:the\s+)?(?:channel\s+)?["']?([^"']+)["']?/i);
  if (deleteChannelMatch && lower.match(/\b(delete channel|remove channel)\b/)) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const target = deleteChannelMatch[1].trim();
    const channel = channelFromName(guild, target);
    if (!channel) return "Channel not found.";
    await channel.delete("Deleted by bot");
    return "Channel deleted.";
  }

  // Rename channel
  const renameChannelMatch = prompt.match(/rename\s+(?:channel\s+)?["']?([^"']+)["']?\s+to\s+["']?([^"']+)["']?/i);
  if (renameChannelMatch) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const channel = channelFromName(guild, renameChannelMatch[1].trim());
    if (!channel) return "Channel not found.";
    await channel.setName(renameChannelMatch[2].trim());
    return `Renamed channel to ${renameChannelMatch[2].trim()}.`;
  }

  // Create role
  const createRoleMatch = prompt.match(/create\s+(?:a\s+)?(?:new\s+)?role\s+(?:called\s+|named\s+)?["']?([^"']+)["']?/i);
  if (createRoleMatch || lower.match(/create\s+role\s/)) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const name = createRoleMatch?.[1] || prompt.replace(/create\s+role\s*/i, "").replace(/["']/g, "").trim();
    if (!name) return null;
    const colorMatch = prompt.match(/(?:color|colour)\s+["']?(#[0-9a-fA-F]{6})["']?/);
    const role = await guild.roles.create({ name, color: colorMatch?.[1] as `#${string}` | undefined });
    return `Created role ${role.name}.`;
  }

  // Delete role
  const deleteRoleMatch = prompt.match(/delete\s+(?:the\s+)?role\s+["']?([^"']+)["']?/i);
  if (deleteRoleMatch) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const role = roleFromName(guild, deleteRoleMatch[1].trim());
    if (!role) return "Role not found.";
    await role.delete("Deleted by bot");
    return "Role deleted.";
  }

  // Give role
  const giveRoleMatch = prompt.match(/(?:give|assign|add)\s+(?:role\s+)?["']?([^"']+)["']?\s+(?:role\s+)?to\s+<@!?\d+>/i);
  if (giveRoleMatch || lower.match(/give\s+.*role\s+to/)) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const target = prompt.match(/<@!?\d+>/)?.[0];
    if (!target) return null;
    const roleName = giveRoleMatch?.[1] || prompt.replace(/give\s+|assign\s+|role\s+to\s+<@!?\d+>/g, "").replace(/<@!?\d+>/g, "").replace(/to\s*$/, "").trim();
    const member = await memberFromMention(guild, target);
    const role = roleFromName(guild, roleName);
    if (!member || !role) return "Could not find member or role.";
    await member.roles.add(role);
    return `Gave ${role.name} to ${member.user.tag}.`;
  }

  // Remove role
  if (lower.match(/\b(remove role|take away|take role)\b/)) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const target = prompt.match(/<@!?\d+>/)?.[0];
    if (!target) return null;
    const roleName = prompt.replace(/remove\s+|role\s+from\s+<@!?\d+>/g, "").replace(/<@!?\d+>/g, "").replace(/from\s*$/, "").trim();
    const member = await memberFromMention(guild, target);
    const role = roleFromName(guild, roleName);
    if (!member || !role) return "Could not find member or role.";
    await member.roles.remove(role);
    return `Removed ${role.name} from ${member.user.tag}.`;
  }

  // Create thread
  const createThreadMatch = prompt.match(/create\s+(?:a\s+)?(?:new\s+)?thread\s+(?:called\s+|named\s+)?["']?([^"']+)["']?/i);
  if (createThreadMatch) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const channel = message.channel;
    if (!channel.isTextBased() || channel.isDMBased()) return "Threads can only be created in server channels.";
    const name = createThreadMatch[1].trim();
    const type = lower.includes("private") ? ChannelType.PrivateThread : ChannelType.PublicThread;
    const thread = await (channel as TextChannel).threads.create({ name, type });
    return `Created thread ${thread.name}.`;
  }

  // Delete thread
  if (lower.match(/\b(delete thread|remove thread)\b/)) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const channel = message.channel;
    if (!channel.isTextBased() || channel.isDMBased()) return "No thread context.";
    if (!("threads" in channel)) return "Threads are not available in this channel type.";
    const textChannel = channel as TextChannel;
    const thread = textChannel.threads.cache.find((t) => t.id === prompt || t.name.toLowerCase().includes(prompt.toLowerCase()));
    if (!thread) return "Thread not found.";
    await thread.delete();
    return "Thread deleted.";
  }

  // Slowmode
  const slowmodeMatch = prompt.match(/slowmode\s+(?:(?:set|to)\s+)?(\d+)\s*(?:seconds?)?/i);
  if (slowmodeMatch) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const channel = message.channel;
    if (!channel.isTextBased()) return "Can only set slowmode in text channels.";
    const seconds = Number(slowmodeMatch[1]);
    await (channel as TextChannel).setRateLimitPerUser(seconds);
    return `Slowmode set to ${seconds} seconds.`;
  }

  // Nickname
  const nickMatch = prompt.match(/(?:change\s+)?nickname\s+(?:of\s+)?<@!?\d+>\s+to\s+["']?([^"']+)["']?/i);
  if (nickMatch) {
    const adminError = needsAdmin();
    if (adminError) return adminError;
    const target = prompt.match(/<@!?\d+>/)?.[0];
    if (!target) return null;
    const member = await memberFromMention(guild, target);
    if (!member) return "Member not found.";
    await member.setNickname(nickMatch[1].trim());
    return `Nickname updated.`;
  }

  return null;
}

// Clean up all bots on process exit.
process.on("SIGINT", async () => {
  for (const [botId, runtime] of activeBots) {
    try {
      if (runtime.telegramRuntime) {
        await stopTelegramPolling(runtime.telegramRuntime);
      }
      runtime.client?.destroy();
      logger.info({ botId }, "Destroyed bot runtime on shutdown");
    } catch (err) {
      logger.warn({ err, botId }, "Error destroying Discord client on shutdown");
    }
  }
  activeBots.clear();
  process.exit(0);
});
