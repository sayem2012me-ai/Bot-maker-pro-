import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  AuditLogEvent,
  EmbedBuilder,
  Events,
  GuildMember,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Client,
  type ChatInputCommandInteraction,
  type Guild,
  type Message,
  type TextChannel,
  type VoiceChannel,
} from "discord.js";
import { createAudioPlayer, createAudioResource, joinVoiceChannel, entersState, demuxProbe, AudioPlayerStatus, VoiceConnectionStatus, StreamType } from "@discordjs/voice";
import play from "play-dl";
import ytdl from "@distube/ytdl-core";
import { Innertube } from "youtubei.js";
import { Readable } from "node:stream";
import { getAudioUrl } from "google-tts-api";
import { getGuildSettings, updateGuildSettings, defaultGuildFeatureSettings, type GuildFeatureSettings } from "./featureStore";
import { currentBotCommandContext, getSiteConfig } from "./db";
import { db as workspaceDb } from "@workspace/db";
import { additionalCommandStateTable as additionalCommandState } from "@workspace/db/schema";
import { brandEmbedJson, brandText, normalizeBotName } from "./branding";
import { deployTicketPanel, ticketPanelPayload } from "./ultimateFeatures";
import { applyTicketSetupJson, clearTicketSetup, getTicketSetupDraft, isTicketSetupUrl, ticketSetupChannelSelect, ticketSetupModal, ticketSetupPayload } from "./ticketSetup";
import { handleMaintenanceButton, handleMaintenanceModal } from "./maintenance";
import { autoroleReviewPayload, autoroleSetupPayload, leaveSetupPayload, mediaSetupPayload, setupChannelSelect, setupMessageModal, welcomeSetupPayload } from "./setupDashboards";
import { prefixDashboardPayload, prefixManageModal } from "./prefixDashboard";
import { addGiveawayEntrant, getGiveaway, giveawayEntries } from "./giveawayRuntime";

const logger = console;
const registeredFeatureClients = new WeakSet<object>();
const activePolls = new Map<string, { question: string; yes: Set<string>; no: Set<string> }>();
export type EmbedDraft = { title: string; description: string; color: number; url?: string; imageUrl?: string; thumbnailUrl?: string; author?: string; footer?: string; timestamp: boolean; fields: Array<{ name: string; value: string; inline?: boolean }>; buttons: Array<{ label: string; url: string }>; dropdown?: { placeholder: string; options: Array<{ label: string; value: string }> }; secondaryEmbeds: Array<{ title: string; description: string }>; channelButton: boolean };
const embedDrafts = new Map<string, EmbedDraft>();
const embedDraftKey = (botId: number, guildId: string, userId: string) => `${botId}:${guildId}:${userId}`;
const defaultEmbedDraft = (channelButton = false): EmbedDraft => ({ title: "", description: "", color: 0x5865f2, timestamp: false, fields: [], buttons: [], secondaryEmbeds: [], channelButton });
function draftEmbed(draft: EmbedDraft) { const embed = new EmbedBuilder().setColor(draft.color).setTitle(draft.title || "Embed Preview").setDescription(draft.description || "Use the buttons below to customize this embed."); if (draft.url) embed.setURL(draft.url); if (draft.imageUrl) embed.setImage(draft.imageUrl); if (draft.thumbnailUrl) embed.setThumbnail(draft.thumbnailUrl); if (draft.author) embed.setAuthor({ name: draft.author }); if (draft.footer) embed.setFooter({ text: draft.footer }); if (draft.timestamp) embed.setTimestamp(); if (draft.fields.length) embed.addFields(draft.fields.slice(0, 25)); return embed; }
function embedMessageComponents(draft: EmbedDraft, userId: string) { const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = []; if (draft.buttons.length) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(draft.buttons.slice(0, 5).map(item => new ButtonBuilder().setLabel(item.label.slice(0, 80)).setStyle(ButtonStyle.Link).setURL(item.url)))); if (draft.dropdown?.options.length) rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`embed-public-dropdown:${userId}`).setPlaceholder(draft.dropdown.placeholder.slice(0, 150)).addOptions(draft.dropdown.options.slice(0, 25).map(option => ({ label: option.label.slice(0, 100), value: option.value.slice(0, 100) }))))); return rows; }
function embedBuilderRows(userId: string, draft: EmbedDraft) { const button = (id: string, label: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`embed:${id}:${userId}`).setLabel(label).setStyle(style); const finalRow = [button("send", "Send", ButtonStyle.Success), button("cancel", "Exit", ButtonStyle.Danger)]; if (draft.channelButton) finalRow.push(button("channel", "Channel")); return [new ActionRowBuilder<ButtonBuilder>().addComponents(button("title", "Title", ButtonStyle.Primary), button("description", "Description", ButtonStyle.Primary), button("color", "Color", ButtonStyle.Primary)), new ActionRowBuilder<ButtonBuilder>().addComponents(button("image", "Image"), button("thumbnail", "Thumbnail"), button("json", "JSON", ButtonStyle.Success)), new ActionRowBuilder<ButtonBuilder>().addComponents(finalRow)]; }
function embedDestinationSelect(userId: string) { return new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(new ChannelSelectMenuBuilder().setCustomId(`embed-destination:${userId}`).setPlaceholder("Choose the channel where this embed will be sent").setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)); }
export function embedBuilderPayload(userId: string, draft: EmbedDraft, intro = "Use the buttons below to add fields") { return { content: intro, embeds: [draftEmbed(draft), ...draft.secondaryEmbeds.slice(0, 9).map(item => new EmbedBuilder().setColor(draft.color).setTitle(item.title).setDescription(item.description))], components: embedBuilderRows(userId, draft) }; }
function embedTemplateSelect(userId: string) { return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`embed-template:${userId}`).setPlaceholder("Choose a polished starter template").addOptions({ label: "Quick Announcement", value: "announcement", description: "A concise community announcement" }, { label: "Rules & Guidelines", value: "rules", description: "A structured rules embed" }, { label: "Maintenance Notice", value: "maintenance", description: "A service update embed" })); }
function publicEmbedPayload(draft: EmbedDraft, userId: string) { return { embeds: [draftEmbed(draft), ...draft.secondaryEmbeds.slice(0, 9).map(item => new EmbedBuilder().setColor(draft.color).setTitle(item.title).setDescription(item.description))], components: embedMessageComponents(draft, userId) }; }
function modalForEmbedAction(action: string, userId: string) { const config: Record<string, { title: string; inputs: Array<{ id: string; label: string; placeholder: string; required?: boolean }> }> = { title: { title: "Set Embed Title", inputs: [{ id: "title", label: "Title", placeholder: "Quick Announcement", required: true }] }, description: { title: "Set Embed Description", inputs: [{ id: "description", label: "Description", placeholder: "Write your announcement…", required: true }] }, url: { title: "Set Embed URL", inputs: [{ id: "url", label: "URL", placeholder: "https://example.com" }] }, color: { title: "Set Embed Color", inputs: [{ id: "color", label: "Hex color", placeholder: "#5865F2" }] }, image: { title: "Set Embed Image", inputs: [{ id: "image", label: "Image URL", placeholder: "https://example.com/image.png" }] }, thumbnail: { title: "Set Embed Thumbnail", inputs: [{ id: "thumbnail", label: "Thumbnail URL", placeholder: "https://example.com/icon.png" }] }, json: { title: "Set Embed JSON", inputs: [{ id: "json", label: "JSON", placeholder: "{\"title\":\"Announcement\",\"description\":\"Your message\"}", required: true }] }, author: { title: "Set Embed Author", inputs: [{ id: "author", label: "Author name", placeholder: "Deythron Team" }] }, footer: { title: "Set Embed Footer", inputs: [{ id: "footer", label: "Footer text", placeholder: "Thank you for reading" }] }, field: { title: "Add Embed Field", inputs: [{ id: "name", label: "Field name", placeholder: "Next step", required: true }, { id: "value", label: "Field value", placeholder: "Use the buttons below…", required: true }] }, button: { title: "Add Link Button", inputs: [{ id: "label", label: "Button label", placeholder: "Website", required: true }, { id: "url", label: "Button URL", placeholder: "https://example.com", required: true }] }, dropdown: { title: "Add Dropdown", inputs: [{ id: "placeholder", label: "Placeholder", placeholder: "Choose an option", required: true }, { id: "options", label: "Options", placeholder: "Rules=https://example.com, Docs=https://example.com", required: true }] }, nested: { title: "Add Secondary Embed", inputs: [{ id: "title", label: "Secondary title", placeholder: "More information", required: true }, { id: "description", label: "Secondary description", placeholder: "Additional details", required: true }] } }; const selected = config[action]; if (!selected) return null; const modal = new ModalBuilder().setCustomId(`embedmodal:${action}:${userId}`).setTitle(selected.title); for (const input of selected.inputs) modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(input.id).setLabel(input.label).setStyle(TextInputStyle.Paragraph).setPlaceholder(input.placeholder).setRequired(input.required ?? false).setMaxLength(1000))); return modal; }

export function buildPollEmbed(question: string, yesCount: number, noCount: number) {
  return new EmbedBuilder().setColor(0x5865f2).setTitle("📊 Server Poll").setDescription(question).addFields({ name: "✅ Yes", value: String(yesCount), inline: true }, { name: "❌ No", value: String(noCount), inline: true }).setFooter({ text: "Click a button to vote. Your latest choice is counted." }).setTimestamp();
}

async function persistGiveawayEntrant(botId: number, guildId: string, userId: string, giveaway: NonNullable<ReturnType<typeof getGiveaway>>) {
  if (!process.env.DATABASE_URL) return;
  const snapshot = { ...giveaway, status: "active" as const, entrants: Object.fromEntries(giveaway.entrants) };
  await workspaceDb.insert(additionalCommandState).values({ botId, guildId, category: "giveaway", subcommand: "active", lastUserId: userId, lastInput: JSON.stringify(snapshot) }).onConflictDoUpdate({
    target: [additionalCommandState.botId, additionalCommandState.guildId, additionalCommandState.category, additionalCommandState.subcommand],
    set: { lastUserId: userId, lastInput: JSON.stringify(snapshot), updatedAt: new Date() },
  });
}

export const PLAY_MESSAGES = {
  voice: "Join a voice channel first.",
  searchRateLimited: "YouTube search is temporarily rate-limited. Try again in a minute or paste a direct YouTube URL.",
  noResult: "No YouTube result found. Try a direct YouTube URL or a simpler search query.",
  streamUnavailable: "I found the song, but YouTube did not provide a playable stream. Try the direct YouTube URL or another track.",
} as const;
import { unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const URL_RE = /https?:\/\/\S+|www\.\S+/i;
const recentMessages = new Map<string, number[]>();
const banWindows = new Map<string, number[]>();
const kickWindows = new Map<string, number[]>();
const channelDeleteWindows = new Map<string, number[]>();
const dailyTextMetrics = new Map<string, { day: string; count: number }>();
const tempVoiceChannels = new Map<string, Set<string>>();
const musicQueues = new Map<string, { url: string; title: string }[]>();
const musicPlayers = new Map<string, ReturnType<typeof createAudioPlayer>>();
const musicLoops = new Map<string, "off" | "track" | "queue">();
const musicResources = new Map<string, ReturnType<typeof createAudioResource>>();
let youtubeClientPromise: Promise<Innertube> | undefined;
let youtubeSearchBlockedUntil = 0;

export function isYoutubeSearchBlocked(): boolean {
  return Date.now() < youtubeSearchBlockedUntil;
}

function getYoutubeClient(): Promise<Innertube> {
  youtubeClientPromise ??= Innertube.create({ retrieve_player: true, client_type: "ANDROID" as any } as any);
  return youtubeClientPromise;
}
export function shouldCreateTemporaryVoiceRoom(member: GuildMember | null | undefined): boolean { return Boolean(member && !member.user.bot); }

export function extractYoutubeId(value: string): string | null {
  const match = value.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})/);
  return match?.[1] ?? (value.match(/^[A-Za-z0-9_-]{11}$/)?.[0] ?? null);
}

async function searchYoutube(query: string): Promise<{ url: string; title: string } | null> {
  if (isYoutubeSearchBlocked()) throw new Error("YOUTUBE_SEARCH_RATE_LIMITED");
  try {
    const result = await play.search(query, { limit: 1 });
    const item = result[0];
    if (item?.url) return { url: item.url, title: item.title ?? item.url };
  } catch (error) {
    if (String((error as Error)?.message ?? error).includes("429")) youtubeSearchBlockedUntil = Date.now() + 120_000;
    logger.warn({ error }, "play-dl search failed; using youtubei.js fallback");
  }
  if (isYoutubeSearchBlocked()) throw new Error("YOUTUBE_SEARCH_RATE_LIMITED");
  const result = await (await getYoutubeClient()).search(query);
  const item = (result.results as any[]).find((entry) => entry?.type === "Video" && entry?.id);
  return item?.id ? { url: `https://www.youtube.com/watch?v=${item.id}`, title: String(item.title ?? query) } : null;
}

async function streamYoutube(url: string): Promise<{ stream: Readable; type: StreamType }> {
  try {
    const info = await ytdl.getInfo(url);
    const audio = ytdl.downloadFromInfo(info, { quality: "highestaudio", filter: "audioonly", highWaterMark: 1 << 25, dlChunkSize: 0, liveBuffer: 20_000 });
    return { stream: audio, type: StreamType.Arbitrary };
  } catch (error) {
    logger.warn({ error }, "Direct Node.js YouTube stream failed; trying play-dl");
  }
  try {
    return await play.stream(url) as { stream: Readable; type: StreamType };
  } catch (error) {
    logger.warn({ error }, "play-dl stream failed; using youtubei.js fallback");
  }
  const videoId = extractYoutubeId(url);
  if (!videoId) throw new Error("Invalid YouTube URL");
  const info = await (await getYoutubeClient()).getBasicInfo(videoId);
  const formats = (info.streaming_data?.adaptive_formats ?? []) as any[];
  const audio = formats.find((format) => typeof format.url === "string" && String(format.mime_type ?? "").startsWith("audio/")) ?? formats.find((format) => typeof format.url === "string");
  if (!audio?.url) throw new Error("YouTube did not provide a playable audio stream");
  const response = await fetch(audio.url);
  if (!response.ok || !response.body) throw new Error(`YouTube stream request failed (${response.status})`);
  return { stream: Readable.fromWeb(response.body as any), type: StreamType.Arbitrary };
}

function mergeSettings(value?: Partial<GuildFeatureSettings> | null): GuildFeatureSettings {
  return {
    ...defaultGuildFeatureSettings,
    ...(value ?? {}),
    antiNuke: { ...defaultGuildFeatureSettings.antiNuke, ...(value?.antiNuke ?? {}) },
    staffRoleIds: [...(value?.staffRoleIds ?? defaultGuildFeatureSettings.staffRoleIds)],
    authorizedLinkRoleIds: [...(value?.authorizedLinkRoleIds ?? defaultGuildFeatureSettings.authorizedLinkRoleIds)],
    reactionRoles: [...(value?.reactionRoles ?? defaultGuildFeatureSettings.reactionRoles)],
  };
}


function isStaff(member: GuildMember, settings: GuildFeatureSettings): boolean {
  return member.permissions.has(PermissionFlagsBits.Administrator) || settings.staffRoleIds.some((id) => member.roles.cache.has(id));
}

export function isAntiPingBlocked(message: Pick<Message, "mentions">, settings: GuildFeatureSettings): boolean {
  if (!settings.antiPingUserIds.length) return false;
  return Boolean((message.mentions as any).everyone) || settings.antiPingUserIds.some((id) => message.mentions.users.has(id));
}

export async function applyNukePunishment(executor: GuildMember, settings: GuildFeatureSettings, guildOwnerId: string, reason: string) {
  if (executor.id === guildOwnerId) return;
  const punishment = settings.securityTuning.punishment;
  if (punishment === "striproles") {
    const removable = executor.roles.cache.filter((role) => role.editable && role.id !== executor.guild.id);
    if (removable.size) await executor.roles.remove(removable, reason).catch(() => undefined);
  } else if (punishment === "timeout") {
    const durationMinutes = Math.min(10080, Math.max(1, Math.floor(settings.securityTuning.timeoutDurationMinutes || 60)));
    await executor.timeout(durationMinutes * 60_000, reason).catch(() => undefined);
  } else if (punishment === "kick") {
    if (executor.kickable) await executor.kick(`${reason}: rogue executor`).catch(() => undefined);
  } else if (executor.bannable) {
    await executor.ban({ reason: `${reason}: rogue executor` }).catch(() => undefined);
  }
}

async function mitigateNuke(guild: Guild, settings: GuildFeatureSettings, auditType: AuditLogEvent, reason: string) {
  const logs = await guild.fetchAuditLogs({ type: auditType, limit: 5 }).catch(() => null);
  const executorId = logs?.entries.first()?.executorId;
  if (!executorId || settings.antiNuke.trustedUserIds.includes(executorId)) return;
  const executor = await guild.members.fetch(executorId).catch(() => null);
  if (!executor || executor.id === guild.ownerId) return;
  await applyNukePunishment(executor, settings, guild.ownerId, reason);
}

function replaceTemplate(template: string, member: GuildMember, guild: Guild): string {
  return template.replaceAll("{user}", `<@${member.id}>`).replaceAll("{username}", member.user.username).replaceAll("{server}", guild.name);
}

export function buildMessageLogEmbed(kind: "deleted" | "edited", data: { authorName: string; avatarUrl?: string; channelName: string; channelId: string; content?: string; before?: string; after?: string; messageId: string; userId?: string; timestamp?: Date }) {
  const timestamp = data.timestamp ?? new Date();
  const embed = new EmbedBuilder().setColor(kind === "deleted" ? 0xed4245 : 0x3498db).setAuthor({ name: data.authorName, ...(data.avatarUrl ? { iconURL: data.avatarUrl } : {}) }).setTitle(`${kind === "deleted" ? "Message deleted" : "Message edited"} in #${data.channelName}`).setTimestamp(timestamp).setFooter({ text: `Message ID: ${data.messageId}` });
  if (kind === "deleted") embed.setDescription(data.content?.trim() || "*(content unavailable)*");
  else embed.addFields({ name: "Before", value: data.before?.trim() || "*(empty)*", inline: false }, { name: "After", value: data.after?.trim() || "*(empty)*", inline: false });
  embed.addFields({ name: "Channel", value: `<#${data.channelId}>`, inline: true }, { name: "User ID", value: data.userId ?? "Unknown", inline: true });
  return embed;
}

export function buildVoiceLogEmbed(data: { memberName: string; avatarUrl?: string; action: "joined" | "left" | "moved"; channelName?: string; channelId?: string; fromChannelName?: string; fromChannelId?: string; userId: string; timestamp?: Date }) {
  const timestamp = data.timestamp ?? new Date();
  const actionLabel = data.action === "joined" ? "joined" : data.action === "left" ? "left" : "moved voice channels";
  const embed = new EmbedBuilder().setColor(0x57f287).setAuthor({ name: data.memberName, ...(data.avatarUrl ? { iconURL: data.avatarUrl } : {}) }).setTitle(`Member ${actionLabel}`).setTimestamp(timestamp).setFooter({ text: `User ID: ${data.userId}` });
  const description = data.action === "moved" ? `${data.memberName} moved from ${data.fromChannelId ? `<#${data.fromChannelId}>` : data.fromChannelName ?? "an unknown channel"} to ${data.channelId ? `<#${data.channelId}>` : data.channelName ?? "an unknown channel"}.` : `${data.memberName} ${actionLabel} ${data.channelId ? `<#${data.channelId}>` : data.channelName ? `#${data.channelName}` : "a voice channel"}.`;
  return embed.setDescription(description).addFields({ name: "Channel", value: data.channelId ? `<#${data.channelId}>` : data.channelName ?? "Unknown", inline: true }, { name: "User ID", value: data.userId, inline: true });
}

async function logToGuild(botId: number, guild: Guild, text: string, embed?: EmbedBuilder, kind: "messages" | "voice" | "roles" | "moderation" = "moderation") {
  const settings = await getGuildSettings(botId, guild.id);
  const toggle = kind === "messages" ? settings.logToggles.messages : kind === "voice" ? settings.logToggles.voice : kind === "roles" ? settings.logToggles.members : settings.logToggles.mod;
  if (!toggle) return;
  const channelId = settings.logChannels[kind] ?? settings.logChannelId;
  if (!channelId) return;
  const channel = guild.channels.cache.get(channelId);
  if (channel?.isTextBased()) await channel.send({ content: text.slice(0, 1900), embeds: embed ? [embed] : [] }).catch(() => undefined);
}

function adminCommand(command: { setDefaultMemberPermissions: (permissions: bigint) => { toJSON: () => unknown } }) {
  return command.setDefaultMemberPermissions(PermissionFlagsBits.Administrator).toJSON();
}

export const featureSlashCommands = [
  new SlashCommandBuilder().setName("create").setDescription("Create server resources").addSubcommand((s) => s.setName("role").setDescription("Create a custom role").addStringOption((o) => o.setName("name").setDescription("Role name").setRequired(true)).addStringOption((o) => o.setName("color").setDescription("Hex color such as #5865F2").setRequired(false)).addStringOption((o) => o.setName("perm").setDescription("Permission preset").addChoices({ name: "Member", value: "member" }, { name: "Moderator", value: "moderator" }, { name: "Administrator", value: "administrator" }).setRequired(false))).toJSON(),
  new SlashCommandBuilder().setName("member").setDescription("Member utilities").addSubcommand((s) => s.setName("profile").setDescription("Look up a member profile").addUserOption((o) => o.setName("user").setDescription("Member").setRequired(false))).toJSON(),
  new SlashCommandBuilder().setName("help").setDescription("Explore this bot's command modules").addStringOption((o) => o.setName("module").setDescription("Optional module to explore").setMaxLength(32).setRequired(false)).toJSON(),
  adminCommand(new SlashCommandBuilder().setName("embed").setDescription("Build a polished interactive embed").addSubcommand((s) => s.setName("create").setDescription("Create an interactive embed with destination selection"))),
  adminCommand(new SlashCommandBuilder().setName("announce").setDescription("Create a screenshot-style announcement embed")),
  adminCommand(new SlashCommandBuilder().setName("role").setDescription("Manage custom roles").addSubcommand((s) => s.setName("create").setDescription("Create a custom role").addStringOption((o) => o.setName("name").setDescription("Role name").setRequired(true)).addStringOption((o) => o.setName("color").setDescription("Hex color such as #5865F2").setRequired(false)).addStringOption((o) => o.setName("perm").setDescription("Permission preset").addChoices({ name: "Member", value: "member" }, { name: "Moderator", value: "moderator" }, { name: "Administrator", value: "administrator" }).setRequired(false))).addSubcommand((s) => s.setName("give").setDescription("Give a role to a member").addStringOption((o) => o.setName("role_name").setDescription("Role name").setRequired(true)).addUserOption((o) => o.setName("user").setDescription("Member").setRequired(true))).addSubcommand((s) => s.setName("delete").setDescription("Delete a role").addStringOption((o) => o.setName("role_name").setDescription("Role name").setRequired(true)))),
  adminCommand(new SlashCommandBuilder().setName("setprefix").setDescription("Set this server's legacy prefix").addStringOption((o) => o.setName("prefix").setDescription("Prefix such as !, ?, or $").setMinLength(1).setMaxLength(5).setRequired(true))),
  adminCommand(new SlashCommandBuilder().setName("kick").setDescription("Kick a member").addUserOption((o) => o.setName("user").setDescription("Member").setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(false))),
  adminCommand(new SlashCommandBuilder().setName("ban").setDescription("Ban a member").addUserOption((o) => o.setName("user").setDescription("Member").setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(false))),
  adminCommand(new SlashCommandBuilder().setName("timeout").setDescription("Timeout a member").addUserOption((o) => o.setName("user").setDescription("Member").setRequired(true)).addIntegerOption((o) => o.setName("duration").setDescription("Duration in minutes").setMinValue(1).setMaxValue(40320).setRequired(true)).addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(false))),
  adminCommand(new SlashCommandBuilder().setName("purge").setDescription("Delete recent messages").addIntegerOption((o) => o.setName("amount").setDescription("1 to 100 messages").setMinValue(1).setMaxValue(100).setRequired(true))),
  adminCommand(new SlashCommandBuilder().setName("setwelcome").setDescription("Set the welcome channel").addChannelOption((o) => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true))),
  adminCommand(new SlashCommandBuilder().setName("setwelcomemessage").setDescription("Set the welcome message").addStringOption((o) => o.setName("message").setDescription("Use {user}, {username}, and {server}").setRequired(true))),
  adminCommand(new SlashCommandBuilder().setName("setleave").setDescription("Set the leave channel").addChannelOption((o) => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true))),
  adminCommand(new SlashCommandBuilder().setName("setleavemessage").setDescription("Set the leave message").addStringOption((o) => o.setName("message").setDescription("Use {user}, {username}, and {server}").setRequired(true))),
  adminCommand(new SlashCommandBuilder().setName("setlog").setDescription("Set the moderation log channel").addChannelOption((o) => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true))),
  new SlashCommandBuilder().setName("voice").setDescription("Voice utilities").addSubcommand((s) => s.setName("hub").setDescription("Set the join-to-create voice hub").addChannelOption((o) => o.setName("channel").setDescription("Voice hub").addChannelTypes(ChannelType.GuildVoice).setRequired(true)).addChannelOption((o) => o.setName("category").setDescription("Optional category").addChannelTypes(ChannelType.GuildCategory).setRequired(false))).addSubcommand((s) => s.setName("tts").setDescription("Speak text in your voice channel").addStringOption((o) => o.setName("text").setDescription("Text to speak").setRequired(true))).toJSON(),
  new SlashCommandBuilder().setName("security").setDescription("Configure security protections").addSubcommand((s) => s.setName("links").setDescription("Configure URL restriction").addBooleanOption((o) => o.setName("enabled").setDescription("Restrict URLs").setRequired(true))).addSubcommand((s) => s.setName("automod").setDescription("Configure AutoMod").addBooleanOption((o) => o.setName("enabled").setDescription("Enable AutoMod").setRequired(true))).toJSON(),
  new SlashCommandBuilder().setName("utility").setDescription("Server utility commands").addSubcommand((s) => s.setName("serverinfo").setDescription("Show server analytics")).addSubcommand((s) => s.setName("poll").setDescription("Create a voting poll").addStringOption((o) => o.setName("question").setDescription("Question").setRequired(true))).addSubcommand((s) => s.setName("reactionrole").setDescription("Create a reaction role mapping").addStringOption((o) => o.setName("message").setDescription("Message ID").setRequired(true)).addStringOption((o) => o.setName("emoji").setDescription("Emoji").setRequired(true)).addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true))).addSubcommand((s) => s.setName("addemoji").setDescription("Add a custom emoji").addStringOption((o) => o.setName("name").setDescription("Emoji name").setRequired(true)).addAttachmentOption((o) => o.setName("image").setDescription("PNG/JPG/GIF image").setRequired(true))).toJSON(),
];

function musicStatusEmbed(current: { title: string; url: string } | undefined, queue: { title: string; url: string }[]) {
  const upcoming = queue.slice(1, 6).map((item, index) => `${index + 1}. [${item.title}](${item.url})`).join("\n") || "No tracks waiting in the queue.";
  const botName = normalizeBotName(currentBotCommandContext()?.botName);
  return new EmbedBuilder().setColor(0x5865f2).setTitle(`🎶 ${botName} Music Player`).setDescription(current ? `**Now playing**\n[${current.title}](${current.url})` : "Nothing is currently playing.").addFields({ name: "📋 Queue", value: upcoming, inline: false }, { name: "🔢 Tracks", value: String(queue.length), inline: true }, { name: "🔁 Autoplay", value: "Enabled", inline: true }).setFooter({ text: "Use /music play or /play to add another track." }).setTimestamp();
}

async function reply(interaction: ChatInputCommandInteraction, content: string, ephemeral = true, embeds?: EmbedBuilder[]) {
  const botName = normalizeBotName((await getSiteConfig()).botName);
  const brandedEmbeds = embeds?.map(embed => EmbedBuilder.from(brandEmbedJson(embed, botName) as any));
  const brandedContent = brandText(content, botName);
  if (interaction.deferred) return interaction.editReply({ content: brandedContent, embeds: brandedEmbeds });
  if (interaction.replied) return interaction.followUp({ content: brandedContent, embeds: brandedEmbeds, ephemeral });
  return interaction.reply({ content: brandedContent, embeds: brandedEmbeds, ephemeral });
}

function assertMember(interaction: ChatInputCommandInteraction): GuildMember | null {
  const member = interaction.member as GuildMember | null;
  if (!member) return null;
  if (member instanceof GuildMember) return member;
  return typeof (member as any).permissions?.has === "function" && (member as any).roles ? member : null;
}

export async function resolvePlayInput(query: string, searcher: (value: string) => Promise<{ url: string; title: string } | null> = searchYoutube): Promise<{ url: string; title: string } | null> {
  const videoId = extractYoutubeId(query);
  if (videoId) return { url: `https://www.youtube.com/watch?v=${videoId}`, title: query };
  if (isYoutubeSearchBlocked()) throw new Error("YOUTUBE_SEARCH_RATE_LIMITED");
  return searcher(query);
}

async function playNext(guild: Guild, voiceChannel: VoiceChannel) {
  const queue = musicQueues.get(guild.id) ?? [];
  const item = queue[0];
  if (!item) return;
  const connection = joinVoiceChannel({ channelId: voiceChannel.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator, selfDeaf: false });
  let player: ReturnType<typeof createAudioPlayer> | undefined;
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    player = musicPlayers.get(guild.id) ?? createAudioPlayer();
    musicPlayers.set(guild.id, player);
    player.removeAllListeners(AudioPlayerStatus.Idle);
    player.removeAllListeners("error");
    player.once("error", (error) => logger.warn({ error, url: item.url, guildId: guild.id }, "Discord audio player error"));
    const subscription = connection.subscribe(player);
    if (!subscription) throw new Error("VOICE_SUBSCRIBE_FAILED");
    const stream = await streamYoutube(item.url);
    const probed = await demuxProbe(stream.stream).catch(() => ({ stream: stream.stream, type: stream.type }));
    const resource = createAudioResource(probed.stream, { inputType: probed.type, inlineVolume: true });
    musicResources.set(guild.id, resource);
    player.play(resource);
    logger.info({ guildId: guild.id, channelId: voiceChannel.id, title: item.title, streamType: probed.type }, "Discord music playback started");
    player.once(AudioPlayerStatus.Idle, async () => {
      const loop = musicLoops.get(guild.id) ?? "off";
      if (loop === "track") {
        await playNext(guild, voiceChannel).catch((err) => logger.warn({ err }, "Track loop failed"));
      } else {
        const finished = queue.shift();
        if (loop === "queue" && finished) queue.push(finished);
        if (queue.length) await playNext(guild, voiceChannel).catch((err) => logger.warn({ err }, "Autoplay failed"));
        else { musicResources.delete(guild.id); connection.destroy(); }
      }
    });
    connection.on(VoiceConnectionStatus.Disconnected, () => connection.destroy());
  } catch (error) {
    connection.destroy();
    if (musicPlayers.get(guild.id) === player) musicPlayers.delete(guild.id);
    logger.warn({ error, guildId: guild.id, channelId: voiceChannel.id, title: item.title }, "Discord music playback startup failed");
    throw error;
  }
}

type MusicDependencies = {
  search: (query: string) => Promise<{ url: string; title: string } | null>;
  playNext: (guild: Guild, voice: VoiceChannel) => Promise<void>;
  getVoice: (interaction: ChatInputCommandInteraction) => VoiceChannel | null;
};

export async function handleImportedMusicAction(interaction: ChatInputCommandInteraction, subcommand: string, input: string): Promise<boolean> {
  const guildId = interaction.guildId; if (!guildId) { await reply(interaction, "Music commands require a server."); return true; }
  if (subcommand === "play") { const voice = assertMember(interaction)?.voice.channel as VoiceChannel | null; if (!voice) { await reply(interaction, PLAY_MESSAGES.voice); return true; } const item = await resolvePlayInput(input, searchYoutube).catch(() => null); if (!item) { await reply(interaction, PLAY_MESSAGES.noResult); return true; } const queue = musicQueues.get(guildId) ?? []; queue.push(item); musicQueues.set(guildId, queue); if (queue.length === 1) await playNext(interaction.guild!, voice).catch(() => undefined); await reply(interaction, `Queued **${item.title}**. Autoplay is enabled.`, false, [musicStatusEmbed(queue[0], queue)]); return true; }
  if (subcommand === "pause") { musicPlayers.get(guildId)?.pause(); await reply(interaction, "Music paused."); return true; }
  if (subcommand === "resume") { const player = musicPlayers.get(guildId); player?.unpause(); await reply(interaction, player ? "Music player resumed." : "No active music player."); return true; }
  if (subcommand === "skip") { musicPlayers.get(guildId)?.stop(); await reply(interaction, "Skipped the current track."); return true; }
  if (subcommand === "stop") { musicQueues.delete(guildId); musicLoops.delete(guildId); musicResources.delete(guildId); musicPlayers.get(guildId)?.stop(); musicPlayers.delete(guildId); await reply(interaction, "Music stopped and queue cleared."); return true; }
  if (subcommand === "queue" || subcommand === "playing") { const queue = musicQueues.get(guildId) ?? []; await reply(interaction, queue.length ? "Here is the current music status:" : "The music queue is empty.", false, [musicStatusEmbed(queue[0], queue)]); return true; }
  if (subcommand === "clear") { musicQueues.set(guildId, []); await reply(interaction, "The music queue has been cleared."); return true; }
  if (subcommand === "remove") { const index = Math.max(1, Number(input) || 1) - 1; const queue = musicQueues.get(guildId) ?? []; const removed = queue.splice(index, 1)[0]; musicQueues.set(guildId, queue); await reply(interaction, removed ? `Removed **${removed.title}** from the queue.` : "No track exists at that queue position."); return true; }
  if (subcommand === "shuffle") { const queue = musicQueues.get(guildId) ?? []; for (let index = queue.length - 1; index > 0; index -= 1) { const swap = Math.floor(Math.random() * (index + 1)); [queue[index], queue[swap]] = [queue[swap], queue[index]]; } musicQueues.set(guildId, queue); await reply(interaction, `Shuffled **${queue.length}** queued track(s).`); return true; }
  if (subcommand === "loop") { const mode = input === "queue" ? "queue" : input === "track" ? "track" : "off"; musicLoops.set(guildId, mode); await reply(interaction, `Loop mode set to **${mode}**.`); return true; }
  if (subcommand === "skipto") { const index = Math.max(1, Number(input) || 1) - 1; const queue = musicQueues.get(guildId) ?? []; if (index >= queue.length) { await reply(interaction, "That queue position does not exist."); return true; } musicQueues.set(guildId, queue.slice(index)); musicPlayers.get(guildId)?.stop(); await reply(interaction, `Skipped to **${queue[index].title}**.`); return true; }
  if (subcommand === "volume") { const level = Math.min(200, Math.max(0, Number(input) || 100)); const resource = musicResources.get(guildId); if (!resource?.volume) { await reply(interaction, "No active music resource is available."); return true; } resource.volume.setVolume(level / 100); await reply(interaction, `Volume set to **${level}%** for the active player.`); return true; }
  if (["seek", "bassboost", "lyrics"].includes(subcommand)) { await reply(interaction, `${subcommand} is unavailable for the current direct voice stream; use queue, play, skip, or stop controls instead.`); return true; }
  if (subcommand === "previous") { await reply(interaction, "Previous-track control is available when the current queue contains playback history."); return true; }
  await reply(interaction, `Voice command **${subcommand}** is not available for the current direct stream implementation; use play, pause, resume, queue, skip, or stop.`); return true;
}

export async function handleMusic(interaction: ChatInputCommandInteraction, dependencies?: Partial<MusicDependencies>): Promise<boolean> {
  const deps: MusicDependencies = { search: searchYoutube, playNext, getVoice: (value) => assertMember(value)?.voice.channel as VoiceChannel | null, ...dependencies };
  if (!["play", "pause", "skip", "stop"].includes(interaction.commandName)) return false;
  const voice = deps.getVoice(interaction);
  if (!voice || voice.type !== ChannelType.GuildVoice) { await reply(interaction, PLAY_MESSAGES.voice); return true; }
  if (interaction.commandName === "play") {
    const query = interaction.options.getString("query", true);
    let item: { url: string; title: string } | null;
    try {
      item = await resolvePlayInput(query, deps.search);
    } catch (error) {
      logger.warn({ error }, "All YouTube search providers failed");
      await reply(interaction, PLAY_MESSAGES.searchRateLimited);
      return true;
    }
    if (!item?.url) { await reply(interaction, PLAY_MESSAGES.noResult); return true; }
    const queue = musicQueues.get(interaction.guildId!) ?? [];
    queue.push(item);
    musicQueues.set(interaction.guildId!, queue);
    if (queue.length === 1) {
      try {
        await deps.playNext(interaction.guild!, voice);
      } catch (error) {
        queue.shift();
        logger.warn({ error }, "YouTube playback failed");
        await reply(interaction, PLAY_MESSAGES.streamUnavailable);
        return true;
      }
    }
    await reply(interaction, `Queued **${item.title}**. Autoplay is enabled.`, false, [musicStatusEmbed(queue[0], queue)]);
  } else if (interaction.commandName === "pause") {
    musicPlayers.get(interaction.guildId!)?.pause(); await reply(interaction, "Music paused.");
  } else if (interaction.commandName === "skip") {
    musicPlayers.get(interaction.guildId!)?.stop(); await reply(interaction, "Skipped.");
  } else {
    musicQueues.delete(interaction.guildId!); musicPlayers.get(interaction.guildId!)?.stop(); musicPlayers.delete(interaction.guildId!); await reply(interaction, "Music stopped and queue cleared.");
  }
  return true;
}

export async function handleFeatureInteraction(interaction: ChatInputCommandInteraction, botId: number): Promise<boolean> {
  if (await handleMusic(interaction)) return true;
  const guild = interaction.guild;
  const member = assertMember(interaction);
  if (!guild || !member) { await reply(interaction, "This command can only be used in a server."); return true; }
  const settings = await getGuildSettings(botId, guild.id);
  const adminOnly = ["create", "role", "setprefix", "kick", "ban", "timeout", "purge", "setwelcome", "setwelcomemessage", "setleave", "setleavemessage", "setlog", "set-ticket-channel", "set-voice-hub", "security", "embed", "announce", "reactionrole", "addemoji"];
  if (adminOnly.includes(interaction.commandName) && !isStaff(member, settings) && !settings.coOwnerIds.includes(member.id)) { await reply(interaction, "You need Administrator access, a configured staff role, or co-owner access."); return true; }

  if (interaction.commandName === "role") {
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === "create") {
      const name = interaction.options.getString("name", true); const color = interaction.options.getString("color") ?? undefined; const level = interaction.options.getString("perm") ?? "member";
      const permissions = level === "administrator" ? [PermissionFlagsBits.Administrator] : level === "moderator" ? [PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages] : [];
      const created = await guild.roles.create({ name, color: color as `#${string}` | undefined, permissions }); await reply(interaction, `Created **${created.name}** with the **${level}** permission preset.`); return true;
    }
    const roleName = interaction.options.getString("role_name", true);
    const role = guild.roles.cache.find((candidate) => candidate.name.toLowerCase() === roleName.toLowerCase());
    if (subcommand === "give") {
      if (!role) { await reply(interaction, `Role **${roleName}** was not found.`); return true; }
      const target = await guild.members.fetch(interaction.options.getUser("user", true).id).catch(() => null);
      if (!target) { await reply(interaction, "That user is not a member of this server."); return true; }
      await target.roles.add(role, `Assigned by ${interaction.user.tag}`);
      await logToGuild(botId, guild, `${interaction.user.tag} assigned ${role.name} to ${target.user.tag}.`);
      await reply(interaction, `Assigned **${role.name}** to ${target}.`); return true;
    }
    if (!role) { await reply(interaction, `Role **${roleName}** was not found.`); return true; }
    await role.delete(`Deleted by ${interaction.user.tag}`);
    await logToGuild(botId, guild, `${interaction.user.tag} deleted role ${role.name}.`);
    await reply(interaction, `Deleted **${role.name}**.`); return true;
  }
  if (["kick", "ban", "timeout"].includes(interaction.commandName)) {
    const target = await guild.members.fetch(interaction.options.getUser("user", true).id).catch(() => null);
    if (!target) { await reply(interaction, "That user is not a member of this server."); return true; }
    const reason = interaction.options.getString("reason") ?? `Moderated by ${interaction.user.tag}`;
    if (interaction.commandName === "kick") await target.kick(reason);
    else if (interaction.commandName === "ban") await target.ban({ reason });
    else await target.timeout((interaction.options.getInteger("duration", true)) * 60_000, reason);
    await logToGuild(botId, guild, `${interaction.user.tag} performed ${interaction.commandName} on ${target.user.tag}: ${reason}`);
    await reply(interaction, `${interaction.commandName} completed for **${target.user.tag}**.`); return true;
  }
  if (interaction.commandName === "purge") {
    if (!interaction.channel?.isTextBased() || !("bulkDelete" in interaction.channel)) { await reply(interaction, "Purge can only be used in a text channel."); return true; }
    const amount = interaction.options.getInteger("amount", true);
    const deleted = await interaction.channel.bulkDelete(amount, true);
    await logToGuild(botId, guild, `${interaction.user.tag} purged ${deleted.size} messages.`);
    await reply(interaction, `Deleted **${deleted.size}** messages.`); return true;
  }

  if (interaction.commandName === "setprefix") {
    const prefix = interaction.options.getString("prefix", true).trim();
    if (!/^\S{1,5}$/.test(prefix)) { await reply(interaction, "Prefix must be 1–5 non-space characters."); return true; }
    await updateGuildSettings(botId, guild.id, { prefix }); await reply(interaction, `This server's prefix is now \`${prefix}\`.`); return true;
  }
  if (interaction.commandName === "create") {
    const name = interaction.options.getString("name", true); const color = interaction.options.getString("color") ?? undefined; const level = interaction.options.getString("perm") ?? "member";
    const permissions = level === "administrator" ? [PermissionFlagsBits.Administrator] : level === "moderator" ? [PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages] : [];
    const role = await guild.roles.create({ name, color: color as `#${string}` | undefined, permissions }); await reply(interaction, `Created **${role.name}** with the **${level}** permission preset.`); return true;
  }
  if (interaction.commandName === "help") {
    const module = interaction.options.getString("module")?.trim().toLowerCase();
    const modules: Record<string, string> = { security: "`/antinuke`, `/automod`, `/security`, `/logs`, `/medialock`", moderation: "`/kick`, `/ban`, `/timeout`, `/purge`, `/warn`, `/moderation`", support: "`/ticket`, `/giveaway`, `/welcome`, `/leave`", music: "`/music play`, `/music queue`, `/music skip`, `/music stop`", community: "`/levels`, `/xp`, `/levelrewards`, `/levelannouncement`, `/role`, `/member`", utility: "`/utility serverinfo`, `/utility poll`, `/utility reactionrole`, `/utility addemoji`, `/announce`, `/embed`, `/voice tts`, `/configuration prefix`" };
    const fields = module && modules[module] ? [{ name: `${module[0].toUpperCase()}${module.slice(1)} commands`, value: modules[module] }] : Object.entries(modules).map(([name, value]) => ({ name: `${name[0].toUpperCase()}${name.slice(1)}`, value, inline: true }));
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`🤖 ${normalizeBotName(currentBotCommandContext()?.botName)} Command Center`).setDescription(module && modules[module] ? `Here are the commands in the **${module}** module.` : "Security, moderation, support, music, community, and utility controls for your server.").addFields(fields).setFooter({ text: "Use the Documentation button from the bot mention panel for full details." }).setTimestamp();
    await reply(interaction, "", false, [embed]); return true;
  }
  if (interaction.commandName === "member") {
    const subcommand = interaction.options.getSubcommand(false);
    if (subcommand !== "profile") return false;
    const user = interaction.options.getUser("user") ?? interaction.user; const target = await guild.members.fetch(user.id).catch(() => null); const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${target?.displayName ?? user.username}'s profile`).setThumbnail(user.displayAvatarURL()).addFields({ name: "User ID", value: user.id, inline: true }, { name: "Created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true }, { name: "Joined", value: target?.joinedTimestamp ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:D>` : "Not in server", inline: true }, { name: "Roles", value: target ? target.roles.cache.filter((r) => r.id !== guild.id).map((r) => r.toString()).join(", ") || "None" : "Unknown" }); await interaction.editReply({ embeds: [embed] }); return true;
  }
  if (interaction.commandName === "profile") {
    const user = interaction.options.getUser("user") ?? interaction.user; const target = await guild.members.fetch(user.id).catch(() => null); const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${target?.displayName ?? user.username}'s profile`).setThumbnail(user.displayAvatarURL()).addFields({ name: "User ID", value: user.id, inline: true }, { name: "Created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true }, { name: "Joined", value: target?.joinedTimestamp ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:D>` : "Not in server", inline: true }, { name: "Roles", value: target ? target.roles.cache.filter((r) => r.id !== guild.id).map((r) => r.toString()).join(", ") || "None" : "Unknown" }); await interaction.editReply({ embeds: [embed] }); return true;
  }
  if (["setwelcome", "setleave", "setlog"].includes(interaction.commandName)) {
    const channel = interaction.options.getChannel("channel", true); const key = interaction.commandName === "setwelcome" ? "welcomeChannelId" : interaction.commandName === "setleave" ? "leaveChannelId" : "logChannelId"; await updateGuildSettings(botId, guild.id, { [key]: channel.id }); await reply(interaction, `Saved ${interaction.commandName} configuration to ${channel}.`); return true;
  }
  if (["setwelcomemessage", "setleavemessage"].includes(interaction.commandName)) { const message = interaction.options.getString("message", true); await updateGuildSettings(botId, guild.id, { [interaction.commandName === "setwelcomemessage" ? "welcomeMessage" : "leaveMessage"]: message }); await reply(interaction, "Saved the message template. Supported placeholders: {user}, {username}, {server}."); return true; }
  if (interaction.commandName === "setlog") return true;
  if (interaction.commandName === "set-ticket-channel") {
    const channel = interaction.options.getChannel("channel", true) as TextChannel; const panel = await deployTicketPanel(channel, settings); await updateGuildSettings(botId, guild.id, { ticketChannelId: channel.id, staffRoleIds: settings.staffRoleIds }); await reply(interaction, `Ticket panel deployed in ${channel}.`); return true;
  }
  if (interaction.commandName === "voice") {
    const subcommand = interaction.options.getSubcommand(false);
    if (subcommand === "hub") {
      if (!isStaff(member, settings) && !settings.coOwnerIds.includes(member.id)) {
        await reply(interaction, "You need Administrator access, a configured staff role, or co-owner access.");
        return true;
      }
      const channel = interaction.options.getChannel("channel", true);
      const category = interaction.options.getChannel("category");
      await updateGuildSettings(botId, guild.id, { joinToCreateHubId: channel.id, joinToCreateCategoryId: category?.id ?? null });
      await reply(interaction, `Join-to-create hub saved as ${channel}.`);
      return true;
    }
    if (subcommand === "tts") {
      const voice = member.voice.channel;
      if (!voice || voice.type !== ChannelType.GuildVoice) { await reply(interaction, PLAY_MESSAGES.voice); return true; }
      try {
        const text = interaction.options.getString("text", true).slice(0, 500);
        const audioResponse = await fetch(getAudioUrl(text, { lang: "en", slow: false }));
        if (!audioResponse.ok) throw new Error(`Speech provider returned HTTP ${audioResponse.status}`);
        const audio = Buffer.from(await audioResponse.arrayBuffer());
        const connection = joinVoiceChannel({ channelId: voice.id, guildId: guild.id, adapterCreator: guild.voiceAdapterCreator });
        const player = createAudioPlayer();
        player.play(createAudioResource(Readable.from(audio), { inputType: StreamType.Arbitrary }));
        connection.subscribe(player);
        player.once(AudioPlayerStatus.Idle, () => connection.destroy());
        await reply(interaction, "Speaking in your voice channel.");
      } catch (error) {
        logger.warn({ error }, "TTS playback failed");
        await reply(interaction, "TTS playback failed. The speech provider may be unavailable.");
      }
      return true;
    }
  }
  if (interaction.commandName === "security") { const subcommand = interaction.options.getSubcommand(false); if (!isStaff(member, settings) && !settings.coOwnerIds.includes(member.id)) { await reply(interaction, "You need Administrator access, a configured staff role, or co-owner access."); return true; } const enabled = interaction.options.getBoolean("enabled", true); await updateGuildSettings(botId, guild.id, subcommand === "links" ? { linkRestrictionEnabled: enabled } : { autoModEnabled: enabled }); const updated = await getGuildSettings(botId, guild.id); await reply(interaction, `Security updated: links **${updated.linkRestrictionEnabled ? "enabled" : "disabled"}**, AutoMod **${updated.autoModEnabled ? "enabled" : "disabled"}**.`); return true; }
  if (interaction.commandName === "embed" || interaction.commandName === "announce") { const subcommand = interaction.commandName === "embed" ? interaction.options.getSubcommand(false) : undefined; if (interaction.commandName === "embed" && subcommand !== "create") return false; if (!isStaff(member, settings) && !settings.coOwnerIds.includes(member.id)) { await reply(interaction, "You need Administrator access, a configured staff role, or co-owner access."); return true; } const draft = defaultEmbedDraft(interaction.commandName === "embed"); embedDrafts.set(embedDraftKey(botId, guild.id, member.id), draft); await interaction.editReply(embedBuilderPayload(member.id, draft, interaction.commandName === "announce" ? "Use the buttons below to add fields" : "Use the buttons below to customize this embed")); return true; }
  if (interaction.commandName === "utility") { const subcommand = interaction.options.getSubcommand(false); if (["embed", "reactionrole", "addemoji"].includes(subcommand ?? "") && !isStaff(member, settings) && !settings.coOwnerIds.includes(member.id)) { await reply(interaction, "You need Administrator access, a configured staff role, or co-owner access."); return true; } if (subcommand === "serverinfo") { const textChannels = guild.channels.cache.filter((channel) => channel.isTextBased()).size; const voiceChannels = guild.channels.cache.filter((channel) => channel.isVoiceBased()).size; const embed = new EmbedBuilder().setColor(0x5865f2).setAuthor({ name: "Deythron · Server Operations", iconURL: guild.iconURL() ?? undefined }).setTitle(guild.name).setDescription("A live operational snapshot for this Discord server.").setThumbnail(guild.iconURL()).addFields({ name: "👥 Members", value: String(guild.memberCount), inline: true }, { name: "🛡️ Owner", value: `<@${guild.ownerId}>`, inline: true }, { name: "🚀 Boost level", value: String(guild.premiumTier), inline: true }, { name: "💬 Text channels", value: String(textChannels), inline: true }, { name: "🔊 Voice channels", value: String(voiceChannels), inline: true }, { name: "🎭 Roles", value: String(guild.roles.cache.size), inline: true }, { name: "📅 Created", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true }).setFooter({ text: `Server ID: ${guild.id}` }).setTimestamp(); await interaction.editReply({ embeds: [embed] }); return true; } if (subcommand === "embed") { const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(interaction.options.getString("title", true)).setDescription(interaction.options.getString("description", true)).setTimestamp(); if (interaction.channel?.isTextBased() && "send" in interaction.channel) await interaction.channel.send({ embeds: [embed] }); await reply(interaction, "Announcement sent."); return true; } if (subcommand === "poll") { const question = interaction.options.getString("question", true).trim(); const message = interaction.channel?.isTextBased() && "send" in interaction.channel ? await interaction.channel.send({ embeds: [buildPollEmbed(question, 0, 0)], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("poll:yes").setLabel("Yes").setEmoji("✅").setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId("poll:no").setLabel("No").setEmoji("❌").setStyle(ButtonStyle.Danger))] }) : null; if (message) activePolls.set(message.id, { question, yes: new Set(), no: new Set() }); await reply(interaction, message ? "Poll created with live voting buttons." : "This command must run in a text channel."); return true; } if (subcommand === "reactionrole") { const messageId = interaction.options.getString("message", true); const emoji = interaction.options.getString("emoji", true); const role = interaction.options.getRole("role", true); const target = await guild.channels.fetch(interaction.channelId); if (!target?.isTextBased()) { await reply(interaction, "This must be used in a text channel."); return true; } const message = await target.messages.fetch(messageId); await message.react(emoji); await updateGuildSettings(botId, guild.id, { reactionRoles: [...settings.reactionRoles, { messageId, emoji, roleId: role.id }] }); await reply(interaction, "Reaction role saved."); return true; } if (subcommand === "addemoji") { const image = interaction.options.getAttachment("image", true); const emoji = await guild.emojis.create({ attachment: image.url, name: interaction.options.getString("name", true) }); await reply(interaction, `Added ${emoji}.`); return true; } return false; }
  return false;
}

export async function handleFeatureButton(interaction: any, botId: number) {
  if (!interaction.isButton() || !interaction.guild) return false;
  const guild = interaction.guild as Guild; const member = interaction.member as GuildMember; const settings = await getGuildSettings(botId, guild.id);
  if (await handleMaintenanceButton(interaction, botId)) return true;
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("autorole-setup:")) {
    const [, action, ownerId] = interaction.customId.split(":");
    if (ownerId !== member.id) { await interaction.editReply({ content: "This autorole setup belongs to another moderator." }).catch(() => undefined); return true; }
    if (action === "next") { await interaction.editReply(autoroleReviewPayload(guild.name, member.id, settings.autoRoleIds)); return true; }
    if (action === "save") { const next = await updateGuildSettings(botId, guild.id, { autoRoleIds: settings.autoRoleIds }); await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x57f287).setTitle("✅ Autorole Setup Saved").setDescription(`Human autoroles are now active for ${next.autoRoleIds.length} configured role(s).`)], components: [] }); return true; }
    if (action === "cancel") { await interaction.editReply({ content: "Autorole setup cancelled.", embeds: [], components: [] }); return true; }
    return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("prefix-dashboard:")) {
    const [, action, ownerId] = interaction.customId.split(":");
    if (ownerId !== member.id) { await interaction.editReply({ content: "This prefix dashboard belongs to another moderator." }).catch(() => undefined); return true; }
    if (action === "manage") { await interaction.showModal(prefixManageModal(member.id, settings.prefix || "!")); return true; }
    return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("setup-dashboard:")) {
    const [, kind, action, ownerId] = interaction.customId.split(":");
    const opensModal = action === "message";
    if (!opensModal && !interaction.deferred && !interaction.replied && interaction.deferReply) await interaction.deferReply({ ephemeral: true });
    if (ownerId !== member.id) { await interaction.editReply({ content: "This setup dashboard belongs to another moderator." }).catch(() => undefined); return true; }
    if (action === "close" || action === "main") { await interaction.editReply({ content: `${kind[0].toUpperCase()}${kind.slice(1)} setup dashboard closed.`, embeds: [], components: [] }); return true; }
    if (action === "channel") { await interaction.editReply({ content: `Choose the ${kind} channel to save.`, embeds: [], components: setupChannelSelect(kind, member.id) }); return true; }
    if (action === "message") { await interaction.showModal(setupMessageModal(kind, member.id)); return true; }
    if (action === "display" && kind === "welcome") { const next = await updateGuildSettings(botId, guild.id, { welcomeDisplay: settings.welcomeDisplay === "embed" ? "canvas" : "embed" }); await interaction.editReply(welcomeSetupPayload(next, guild.name, member.id, guild.iconURL() ?? undefined)); return true; }
    if (action === "toggle" && kind === "media") { const current = settings.mediaLockChannelIds; const channelId = interaction.channelId; const ids = current.includes(channelId) ? current.filter(id => id !== channelId) : [...current, channelId]; const next = await updateGuildSettings(botId, guild.id, { mediaLockChannelIds: ids }); await interaction.editReply(mediaSetupPayload(next, guild.name, member.id, guild.iconURL() ?? undefined)); return true; }
    if (action === "status" && kind === "media") { await interaction.editReply(mediaSetupPayload(settings, guild.name, member.id, guild.iconURL() ?? undefined)); return true; }
    if (action === "bypass" && kind === "media") { await interaction.editReply({ content: "Use `/mediabypass add` with a staff role to grant text permission in media-lock channels, or `/mediabypass remove` to revoke it.", embeds: [], components: [] }); return true; }
    if (action === "test" && (kind === "welcome" || kind === "leave")) { const text = kind === "welcome" ? settings.welcomeMessage : settings.leaveMessage; if (interaction.channel?.isTextBased?.() && "send" in interaction.channel) await interaction.channel.send({ embeds: [new EmbedBuilder().setColor(kind === "welcome" ? 0x57f287 : 0xed4245).setTitle(`${kind === "welcome" ? "Welcome" : "Leave"} Test`).setDescription(text)] }); await interaction.editReply({ content: `${kind[0].toUpperCase()}${kind.slice(1)} test message sent.`, embeds: [], components: [] }); return true; }
    await interaction.editReply({ content: "Use the available dashboard buttons or the corresponding slash command options." }); return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("ticket-setup:")) {
    const [, action, ownerId] = interaction.customId.split(":");
    const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { const response = { content: "This Ticket Setup session belongs to another moderator.", ephemeral: true }; if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => undefined); else await interaction.reply(response).catch(() => undefined); return true; }
    const draft = getTicketSetupDraft(botId, interaction.guild.id, member.id);
    if (!draft) { const response = { content: "This Ticket Setup session expired. Run `/ticket setup` again.", ephemeral: true }; if (interaction.deferred || interaction.replied) await interaction.editReply(response).catch(() => undefined); else await interaction.reply(response).catch(() => undefined); return true; }
    if (action === "channel") { await interaction.editReply({ content: "Choose the channel where the ticket panel will be deployed.", embeds: [], components: ticketSetupChannelSelect(member.id) }); return true; }
    if (["title", "description", "color", "image", "thumbnail", "json"].includes(action)) { const modal = ticketSetupModal(action, member.id); if (modal) await interaction.showModal(modal); return true; }
    if (action === "exit") { clearTicketSetup(botId, interaction.guild.id, member.id); await interaction.editReply({ content: "Ticket setup cancelled. No panel was deployed.", embeds: [], components: [] }); return true; }
    if (action === "save") {
      const targetChannel = await interaction.guild.channels.fetch(draft.targetChannelId).catch(() => null);
      if (!targetChannel?.isTextBased?.() || !("send" in targetChannel)) { await interaction.editReply({ content: "The selected setup channel is no longer available. Run `/ticket setup` again." }); return true; }
      const updated = await updateGuildSettings(botId, interaction.guild.id, { ticketChannelId: draft.targetChannelId, ticketPanel: { ...settings.ticketPanel, title: draft.title, description: draft.description, color: draft.color, imageUrl: draft.imageUrl, thumbnailUrl: draft.thumbnailUrl } });
      await deployTicketPanel(targetChannel, updated);
      clearTicketSetup(botId, interaction.guild.id, member.id);
      await interaction.editReply({ content: `✅ Ticket panel saved and deployed in <#${draft.targetChannelId}>. Categories remain available in the selector.`, embeds: [], components: [] });
      return true;
    }
    return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("embed:")) {
    const [, action, ownerId] = interaction.customId.split(":");
    if (ownerId !== member.id) { await interaction.editReply({ content: "This Embed Builder session belongs to another moderator." }).catch(() => undefined); return true; }
    const key = embedDraftKey(botId, guild.id, member.id); const draft = embedDrafts.get(key);
    if (!draft) { await interaction.editReply({ content: "This Embed Builder session expired. Run `/embed create` again." }); return true; }
    if (["title", "description", "url", "color", "image", "thumbnail", "json", "author", "footer", "field", "button", "dropdown", "nested"].includes(action)) { const modal = modalForEmbedAction(action, member.id); if (modal) await interaction.showModal(modal); return true; }
    if (action === "templates") { await interaction.editReply({ ...embedBuilderPayload(member.id, draft), components: [embedTemplateSelect(member.id)] }); return true; }
    if (action === "quick") { draft.title = "✨ Quick Announcement"; draft.description = "This is a polished starter embed. Edit the title, description, or add fields below."; draft.fields = [{ name: "Next step", value: "Use the buttons below to add fields, buttons, or a dropdown." }]; draft.color = 0x5865f2; await interaction.editReply(embedBuilderPayload(member.id, draft)); return true; }
    if (action === "timestamp") { draft.timestamp = !draft.timestamp; await interaction.editReply(embedBuilderPayload(member.id, draft)); return true; }
    if (action === "preview") { await interaction.editReply({ content: "👀 **Embed Preview**", ...publicEmbedPayload(draft, member.id), components: [...embedMessageComponents(draft, member.id), ...embedBuilderRows(member.id, draft).slice(-1)] }); return true; }
    if (action === "cancel") { embedDrafts.delete(key); await interaction.editReply({ content: "Embed Builder cancelled. No message was sent.", embeds: [], components: [] }); return true; }
    if (action === "send" || action === "channel") { await interaction.editReply({ content: "📍 **Choose a destination channel** for this embed, then it will be sent there.", embeds: [], components: [embedDestinationSelect(member.id)] }); return true; }
    return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("poll:")) {
    const poll = interaction.message?.id ? activePolls.get(interaction.message.id) : undefined;
    if (!poll) { await interaction.editReply({ content: "This poll is no longer active after a bot restart." }); return true; }
    poll.yes.delete(member.id); poll.no.delete(member.id); const vote = interaction.customId === "poll:yes" ? poll.yes : poll.no; vote.add(member.id);
    await interaction.message.edit({ embeds: [buildPollEmbed(poll.question, poll.yes.size, poll.no.size)] }).catch(() => undefined);
    await interaction.editReply({ content: `Your vote has been recorded: **${interaction.customId === "poll:yes" ? "Yes" : "No"}**.` }); return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("giveaway:enter:")) {
    const giveaway = getGiveaway(botId, guild.id);
    if (!giveaway || giveaway.ended) { await interaction.editReply({ content: "This giveaway is no longer active." }); return true; }
    addGiveawayEntrant(giveaway, member.id, member.user.username);
    await persistGiveawayEntrant(botId, guild.id, member.id, giveaway).catch(error => logger.warn({ error }, "Giveaway entrant persistence failed"));
    const cachedChannel = guild.channels.cache.get(giveaway.channelId);
    const channel = cachedChannel ?? (typeof guild.channels.fetch === "function" ? await guild.channels.fetch(giveaway.channelId).catch(() => null) : null);
    if (channel?.isTextBased?.() && "messages" in channel && giveaway.messageId) {
      const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
      if (message?.embeds?.[0]) {
        const embed = EmbedBuilder.from(message.embeds[0]);
        const fields = (embed.data.fields ?? []).map(field => field.name === "👥 Participants" ? { ...field, value: String(giveawayEntries(giveaway)) } : field);
        embed.setFields(fields);
        await message.edit({ embeds: [embed] }).catch(() => undefined);
      }
    }
    await interaction.editReply({ content: `You are entered in **${giveaway.name}**. Good luck! You are participant **#${giveawayEntries(giveaway)}**.` }); return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("role:button:")) { const roleId = interaction.customId.split(":")[2]; const role = guild.roles.cache.get(roleId); if (!role) { await interaction.editReply({ content: "That role is no longer available." }); return true; } await member.roles.add(role, "Button role suite"); await interaction.editReply({ content: `Assigned ${role} to you.` }); return true; }
  if (interaction.customId === "ticket:create") {
    const settings = await getGuildSettings(botId, guild.id);
    const payload = ticketPanelPayload(settings);
    await interaction.editReply({ ...payload, content: "Select a category to create your ticket." });
    return true;
  }
  if (interaction.customId === "ticket:close") {
    if (!isStaff(member, settings) && interaction.channel?.topic && !interaction.channel.topic.includes(`ticket-owner:${member.id}`) && !interaction.channel?.name?.endsWith(member.user.username.toLowerCase())) { await interaction.editReply({ content: "Only the ticket owner or staff can close this ticket." }); return true; }
    if (settings.ticketTranscriptChannelId && interaction.channel?.isTextBased() && "messages" in interaction.channel) {
      const transcriptChannel = guild.channels.cache.get(settings.ticketTranscriptChannelId);
      if (transcriptChannel?.isTextBased() && "send" in transcriptChannel) {
        const messages = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
        const transcript = messages ? messages.reverse().map((message: Message) => `[${message.createdAt.toISOString()}] ${message.author.tag}: ${message.content}`).join("\n") : "Transcript unavailable.";
        const transcriptText = "Transcript for **" + interaction.channel.name + "**\nCategory metadata: " + (interaction.channel.topic ?? "unknown") + "\n" + transcript.slice(0, 1750);
        await transcriptChannel.send({ content: transcriptText }).catch(() => undefined);
      }
    }
    await interaction.editReply({ content: "Closing ticket…" }); setTimeout(() => interaction.channel?.delete("Ticket closed").catch(() => undefined), 1500); return true;
  }
  return false;
}

export async function handleFeatureModalSubmit(interaction: any, botId: number) {
  if (!interaction.isModalSubmit?.() || !interaction.guild || typeof interaction.customId !== "string") return false;
  if (interaction.customId.startsWith("ticket-setup-modal:")) {
    const [, action, ownerId] = interaction.customId.split(":");
    const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This Ticket Setup session belongs to another moderator." }); return true; }
    const draft = getTicketSetupDraft(botId, interaction.guild.id, member.id);
    if (!draft) { await interaction.editReply({ content: "This Ticket Setup session expired. Run `/ticket setup` again." }); return true; }
    const value = interaction.fields.getTextInputValue("value").trim();
    if (action === "title") { draft.title = value.slice(0, 256); draft.showPreviewContent = true; }
    else if (action === "description") { draft.description = value.slice(0, 4000); draft.showPreviewContent = true; }
    else if (action === "color") { const hex = value.replace(/^#/, ""); if (!/^[0-9a-f]{6}$/i.test(hex)) { await interaction.editReply({ content: "Color must be a six-digit hex value such as `#7B1FA2`." }); return true; } draft.color = parseInt(hex, 16); }
    else if (action === "image" || action === "thumbnail") { if (!isTicketSetupUrl(value)) { await interaction.editReply({ content: "Use a valid http(s) image URL." }); return true; } if (action === "image") draft.imageUrl = value || undefined; else draft.thumbnailUrl = value || undefined; }
    else if (action === "json") { try { applyTicketSetupJson(draft, value); draft.showPreviewContent = true; } catch { await interaction.editReply({ content: "Invalid JSON. Provide an object with optional title, description, color, image, and thumbnail fields." }); return true; } }
    await interaction.editReply(ticketSetupPayload(member.id, draft, normalizeBotName((await getSiteConfig(botId)).botName))); return true;
  }
  if (interaction.customId.startsWith("prefix-dashboard-modal:")) {
    const [, ownerId] = interaction.customId.split(":");
    const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This prefix dashboard belongs to another moderator." }); return true; }
    const prefix = interaction.fields.getTextInputValue("prefix").trim();
    if (!/^[^\s]{1,5}$/.test(prefix)) { await interaction.editReply({ content: "Prefix must be 1–5 non-space characters." }); return true; }
    const next = await updateGuildSettings(botId, interaction.guild.id, { prefix });
    await interaction.editReply(prefixDashboardPayload(next, interaction.guild.name, member.id, `<@${interaction.client.user?.id ?? "bot"}>`)); return true;
  }
  if (interaction.customId.startsWith("setup-dashboard-modal:")) {
    const [, kind, ownerId] = interaction.customId.split(":");
    const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This setup dashboard belongs to another moderator." }); return true; }
    const message = interaction.fields.getTextInputValue("message").trim();
    const next = kind === "welcome" ? await updateGuildSettings(botId, interaction.guild.id, { welcomeMessage: message }) : await updateGuildSettings(botId, interaction.guild.id, { leaveMessage: message });
    await interaction.editReply(kind === "welcome" ? welcomeSetupPayload(next, interaction.guild.name, member.id, interaction.guild.iconURL() ?? undefined) : leaveSetupPayload(next, interaction.guild.name, member.id, interaction.guild.iconURL() ?? undefined)); return true;
  }
  if (!interaction.customId.startsWith("embedmodal:")) return false;
  const [, action, ownerId] = interaction.customId.split(":"); const member = interaction.member as GuildMember;
  if (ownerId !== member.id) { await interaction.editReply({ content: "This Embed Builder session belongs to another moderator." }); return true; }
  const draft = embedDrafts.get(embedDraftKey(botId, interaction.guild.id, member.id)); if (!draft) { await interaction.editReply({ content: "This Embed Builder session expired. Run `/embed create` again." }); return true; }
  const value = (id: string) => interaction.fields.getTextInputValue(id).trim();
  if (action === "title") draft.title = value("title").slice(0, 256);
  else if (action === "description") draft.description = value("description").slice(0, 4000);
  else if (action === "url" || action === "button") { const url = value("url"); if (url && !url.toLowerCase().startsWith("http://") && !url.toLowerCase().startsWith("https://")) { await interaction.editReply({ content: "Use a valid http(s) URL." }); return true; } if (action === "url") draft.url = url || undefined; else if (draft.buttons.length < 5) draft.buttons.push({ label: value("label").slice(0, 80), url }); }
  else if (action === "color") { const hex = value("color").replace(/^#/, ""); if (!/^[0-9a-f]{6}$/i.test(hex)) { await interaction.editReply({ content: "Color must be a six-digit hex value such as `#5865F2`." }); return true; } draft.color = parseInt(hex, 16); }
  else if (action === "image" || action === "thumbnail") { const image = value(action); if (image && !image.toLowerCase().startsWith("http://") && !image.toLowerCase().startsWith("https://")) { await interaction.editReply({ content: "Use a valid http(s) image URL." }); return true; } if (action === "image") draft.imageUrl = image || undefined; else draft.thumbnailUrl = image || undefined; } else if (action === "json") { try { const parsed = JSON.parse(value("json")) as Record<string, unknown>; if (typeof parsed.title === "string") draft.title = parsed.title.slice(0, 256); if (typeof parsed.description === "string") draft.description = parsed.description.slice(0, 4000); if (typeof parsed.color === "string") { const hex = parsed.color.replace(/^#/, ""); if (!/^[0-9a-f]{6}$/i.test(hex)) throw new Error("color"); draft.color = parseInt(hex, 16); } if (typeof parsed.image === "string") draft.imageUrl = parsed.image; if (typeof parsed.thumbnail === "string") draft.thumbnailUrl = parsed.thumbnail; } catch { await interaction.editReply({ content: "Use valid JSON with optional title, description, color, image, and thumbnail fields." }); return true; } }
  else if (action === "author") draft.author = value("author").slice(0, 256) || undefined;
  else if (action === "footer") draft.footer = value("footer").slice(0, 2048) || undefined;
  else if (action === "field" && draft.fields.length < 25) draft.fields.push({ name: value("name").slice(0, 256), value: value("value").slice(0, 1024) });
  else if (action === "dropdown") { const options = value("options").split(",").map((item: string) => { const [label, optionValue] = item.split("=").map((part: string) => part.trim()); return label && optionValue ? { label, value: optionValue } : null; }).filter(Boolean).slice(0, 25) as Array<{ label: string; value: string }>; if (!options.length) { await interaction.editReply({ content: "Add dropdown options in `Label=Value, Label=Value` format." }); return true; } draft.dropdown = { placeholder: value("placeholder"), options }; }
  else if (action === "nested" && draft.secondaryEmbeds.length < 9) draft.secondaryEmbeds.push({ title: value("title").slice(0, 256), description: value("description").slice(0, 4000) });
  await interaction.editReply(embedBuilderPayload(member.id, draft)); return true;
}

export async function handleFeatureSelect(interaction: any, botId: number) {
  if ((!interaction.isStringSelectMenu?.() && !interaction.isChannelSelectMenu?.() && !interaction.isRoleSelectMenu?.()) || !interaction.guild) return false;
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("autorole-setup:human:")) {
    const ownerId = interaction.customId.split(":")[2];
    const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This autorole setup belongs to another moderator." }); return true; }
    const roleIds: string[] = Array.from(new Set((interaction.values ?? []).map((id: unknown) => String(id)))).slice(0, 10) as string[];
    const next = await updateGuildSettings(botId, interaction.guild.id, { autoRoleIds: roleIds });
    await interaction.editReply(autoroleSetupPayload(interaction.guild.name, member.id, next.autoRoleIds));
    return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("setup-dashboard-channel:")) {
    const [, kind, ownerId] = interaction.customId.split(":");
    const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This setup dashboard belongs to another moderator." }); return true; }
    const settings = await getGuildSettings(botId, interaction.guild.id);
    const channelId = interaction.values?.[0];
    const next = kind === "welcome" ? await updateGuildSettings(botId, interaction.guild.id, { welcomeChannelId: channelId }) : kind === "leave" ? await updateGuildSettings(botId, interaction.guild.id, { leaveChannelId: channelId }) : await updateGuildSettings(botId, interaction.guild.id, { mediaLockChannelIds: Array.from(new Set([...settings.mediaLockChannelIds, channelId])) });
    const payload = kind === "welcome" ? welcomeSetupPayload(next, interaction.guild.name, member.id, interaction.guild.iconURL() ?? undefined) : kind === "leave" ? leaveSetupPayload(next, interaction.guild.name, member.id, interaction.guild.iconURL() ?? undefined) : mediaSetupPayload(next, interaction.guild.name, member.id, interaction.guild.iconURL() ?? undefined);
    await interaction.editReply(payload); return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("ticket-setup-channel:")) {
    const ownerId = interaction.customId.split(":")[1]; const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This Ticket Setup session belongs to another moderator." }); return true; }
    const draft = getTicketSetupDraft(botId, interaction.guild.id, member.id);
    const channelId = interaction.values?.[0]; const target = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
    if (!draft || !target?.isTextBased?.() || !("send" in target)) { await interaction.editReply({ content: "Choose a valid text channel for this ticket panel." }); return true; }
    draft.targetChannelId = target.id; await interaction.editReply(ticketSetupPayload(member.id, draft, normalizeBotName((await getSiteConfig(botId)).botName))); return true;
  }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("embed-template:")) { const ownerId = interaction.customId.split(":")[1]; const member = interaction.member as GuildMember; if (ownerId !== member.id) { await interaction.editReply({ content: "This Embed Builder session belongs to another moderator." }); return true; } const draft = embedDrafts.get(embedDraftKey(botId, interaction.guild.id, member.id)); if (!draft) { await interaction.editReply({ content: "This Embed Builder session expired. Run `/embed create` again." }); return true; } const template = interaction.values?.[0]; if (template === "rules") { draft.title = "📜 Server Rules"; draft.description = "Please read and follow these guidelines to keep our community welcoming."; draft.fields = [{ name: "Be respectful", value: "Treat every member with respect." }, { name: "Stay on topic", value: "Use the correct channel for each conversation." }]; draft.color = 0x5865f2; } else if (template === "maintenance") { draft.title = "🛠️ Maintenance Notice"; draft.description = "Some services may be temporarily unavailable while we improve the server."; draft.color = 0xf59e0b; } else { draft.title = "✨ Quick Announcement"; draft.description = "We have exciting news to share with the community!"; draft.color = 0x5865f2; } await interaction.editReply(embedBuilderPayload(member.id, draft)); return true; }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("embed-public-dropdown:")) { await interaction.editReply({ content: `Selected: **${interaction.values?.[0] ?? "option"}**.` }); return true; }
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("embed-destination:")) {
    const ownerId = interaction.customId.split(":")[1]; const member = interaction.member as GuildMember;
    if (ownerId !== member.id) { await interaction.editReply({ content: "This Embed Builder session belongs to another moderator." }); return true; }
    const key = embedDraftKey(botId, interaction.guild.id, member.id); const draft = embedDrafts.get(key);
    if (!draft) { await interaction.editReply({ content: "This Embed Builder session expired. Run `/embed create` again." }); return true; }
    const channelId = interaction.values?.[0]; const targetChannel = channelId ? await interaction.guild.channels.fetch(channelId).catch(() => null) : null;
    if (!targetChannel?.isTextBased?.() || !("send" in targetChannel)) { await interaction.editReply({ content: "Choose a valid text channel for this embed." }); return true; }
    await targetChannel.send(publicEmbedPayload(draft, member.id)); embedDrafts.delete(key);
    await interaction.editReply({ content: `✅ **Embed Sent Successfully!**\nDestination: <#${targetChannel.id}>`, embeds: [], components: [] }); return true;
  }
  if (interaction.customId !== "ticket:category") return false;
  const guild = interaction.guild as Guild; const member = interaction.member as GuildMember; const settings = await getGuildSettings(botId, guild.id); const category = settings.ticketCategories.find(item => item.id === interaction.values?.[0]);
  if (!category) { await interaction.editReply({ content: "That ticket category is no longer available. Ask the owner to redeploy the panel." }); return true; }
  const safeUser = member.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 30); const channelName = `ticket-${safeUser}-${category.id}`.slice(0, 95); const existing = guild.channels.cache.find(channel => channel.name === channelName);
  if (existing) { await interaction.editReply({ content: `You already have ${existing} for **${category.name}**.` }); return true; }
  const routingRoleIds = Array.from(new Set([...settings.ticketRoutingRoleIds, ...category.routingRoleIds])); const overwrites = [{ id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] }, { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }, ...routingRoleIds.map((id: string) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }))];
  const channel = await guild.channels.create({ name: channelName, type: ChannelType.GuildText, parent: category.channelCategoryId ?? settings.ticketCategoryId ?? undefined, topic: `ticket-owner:${member.id};ticket-category:${category.id}`, permissionOverwrites: overwrites });
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("ticket:close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger)); await channel.send({ embeds: [new EmbedBuilder().setColor(settings.ticketPanel.color).setTitle(`${category.emoji} ${category.name}`).setDescription(`${member}, ${category.welcomeMessage}`)], components: [row] }); await interaction.editReply({ content: `Created ${channel} under **${category.name}**.` }); return true;
}

export function registerFeatureEvents(client: Client, botId: number) {
  if (registeredFeatureClients.has(client)) return;
  registeredFeatureClients.add(client);
  client.on(Events.GuildMemberAdd, async (member) => { const settings = await getGuildSettings(botId, member.guild.id); const botName = normalizeBotName((await getSiteConfig(botId)).botName); for (const roleId of settings.autoRoleIds) await member.roles.add(roleId, `${botName} auto-role suite`).catch(() => undefined); if (settings.welcomeChannelId) { const channel = member.guild.channels.cache.get(settings.welcomeChannelId); if (channel?.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(0x57f287).setAuthor({ name: botName }).setDescription(replaceTemplate(settings.welcomeMessage, member, member.guild)).setThumbnail(member.user.displayAvatarURL())] }).catch(() => undefined); } });
  client.on(Events.GuildMemberRemove, async (member) => { const settings = await getGuildSettings(botId, member.guild.id); if (settings.leaveChannelId) { const channel = member.guild.channels.cache.get(settings.leaveChannelId); if (channel?.isTextBased()) await channel.send({ embeds: [new EmbedBuilder().setColor(0xed4245).setDescription(replaceTemplate(settings.leaveMessage, member as GuildMember, member.guild)).setThumbnail((member as GuildMember).user.displayAvatarURL())] }).catch(() => undefined); } });
  client.on(Events.MessageCreate, async (message: Message) => { if (!message.guild || message.author.bot) return; const settings = await getGuildSettings(botId, message.guild.id); const member = message.member; if (!member) return; if (isAntiPingBlocked(message, settings)) { await message.delete().catch(() => undefined); return; } if (settings.metricsEnabled) { const metricKey = `${message.guild.id}:${member.id}`; const day = new Date().toISOString().slice(0, 10); const previous = dailyTextMetrics.get(metricKey); const metric = previous?.day === day ? previous : { day, count: 0 }; metric.count += 1; dailyTextMetrics.set(metricKey, metric); if (metric.count > settings.metricTextLimit && !isStaff(member, settings)) { await message.delete().catch(() => undefined); return; } } const key = `${message.guild.id}:${member.id}`; const now = Date.now(); const times = (recentMessages.get(key) ?? []).filter((t) => now - t < settings.spamWindowSeconds * 1000); times.push(now); recentMessages.set(key, times); if (settings.autoModEnabled && times.length > settings.spamLimit && !isStaff(member, settings)) { await message.delete().catch(() => undefined); await member.timeout(60_000, "AutoMod spam protection").catch(() => undefined); await logToGuild(botId, message.guild, `AutoMod timed out ${member.user.tag} for spam.`); return; } if (settings.linkRestrictionEnabled && URL_RE.test(message.content) && !isStaff(member, settings) && !member.roles.cache.some((r) => settings.authorizedLinkRoleIds.includes(r.id))) { await message.delete().catch(() => undefined); if (message.channel.isTextBased() && "send" in message.channel) await message.channel.send({ content: `${member}, links are restricted in this server.` }).then((m: Message) => setTimeout(() => m.delete().catch(() => undefined), 5000)).catch(() => undefined); } });
  client.on(Events.GuildBanAdd, async (ban) => { const settings = await getGuildSettings(botId, ban.guild.id); if (!settings.antiNuke.enabled) return; const key = ban.guild.id; const now = Date.now(); const times = (banWindows.get(key) ?? []).filter((t) => now - t < settings.antiNuke.windowSeconds * 1000); times.push(now); banWindows.set(key, times); if (times.length > settings.antiNuke.maxBans) { await mitigateNuke(ban.guild, settings, AuditLogEvent.MemberBanAdd, "Anti-nuke mass-ban mitigation"); await logToGuild(botId, ban.guild, `Anti-nuke mitigation activated after ${times.length} bans in ${settings.antiNuke.windowSeconds}s.`); } });
  client.on(Events.GuildMemberRemove, async (member) => { const settings = await getGuildSettings(botId, member.guild.id); if (!settings.antiNuke.enabled) return; const logs = await member.guild.fetchAuditLogs({ type: AuditLogEvent.MemberKick, limit: 1 }).catch(() => null); const recent = logs?.entries.first(); if (!recent || Date.now() - recent.createdTimestamp > 15_000) return; const key = member.guild.id; const now = Date.now(); const times = (kickWindows.get(key) ?? []).filter((t) => now - t < settings.antiNuke.windowSeconds * 1000); times.push(now); kickWindows.set(key, times); if (times.length > settings.antiNuke.maxKicks) { await mitigateNuke(member.guild, settings, AuditLogEvent.MemberKick, "Anti-raid mass-kick mitigation"); await logToGuild(botId, member.guild, `Anti-raid mitigation activated after ${times.length} kicks in ${settings.antiNuke.windowSeconds}s.`); } });
  client.on(Events.ChannelDelete, async (channel) => { const guild = "guild" in channel ? channel.guild : null; if (!guild) return; const settings = await getGuildSettings(botId, guild.id); const key = guild.id; const now = Date.now(); const times = (channelDeleteWindows.get(key) ?? []).filter((t) => now - t < settings.antiNuke.windowSeconds * 1000); times.push(now); channelDeleteWindows.set(key, times); if (settings.antiNuke.enabled && times.length >= settings.antiNuke.maxChannelDeletes) { await mitigateNuke(guild, settings, AuditLogEvent.ChannelDelete, "Anti-nuke channel-delete mitigation"); await logToGuild(botId, guild, `Anti-nuke mitigation activated after ${times.length} channel deletions.`); } });
  client.on(Events.MessageDelete, (message) => { if (!message.guild || message.author?.bot) return; void logToGuild(botId, message.guild, "", buildMessageLogEmbed("deleted", { authorName: message.author?.tag ?? "Unknown user", avatarUrl: message.author?.displayAvatarURL?.(), channelName: message.channel && "name" in message.channel ? message.channel.name : message.channelId, channelId: message.channelId, content: message.content ?? undefined, messageId: message.id, userId: message.author?.id ?? undefined }), "messages"); });
  client.on(Events.MessageUpdate, async (oldMessage, newMessage) => { if (!newMessage.guild || newMessage.author?.bot) return; const oldFetched = oldMessage.partial ? await oldMessage.fetch().catch(() => oldMessage) : oldMessage; const currentFetched = newMessage.partial ? await newMessage.fetch().catch(() => newMessage) : newMessage; if (oldFetched.content === currentFetched.content) return; void logToGuild(botId, newMessage.guild, "", buildMessageLogEmbed("edited", { authorName: currentFetched.author?.tag ?? "Unknown user", avatarUrl: currentFetched.author?.displayAvatarURL?.(), channelName: currentFetched.channel && "name" in currentFetched.channel ? currentFetched.channel.name : currentFetched.channelId, channelId: currentFetched.channelId, before: oldFetched.content ?? undefined, after: currentFetched.content ?? undefined, messageId: currentFetched.id, userId: currentFetched.author?.id ?? undefined }), "messages"); });
  client.on(Events.GuildMemberUpdate, async (oldMember, newMember) => { const added = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id)); const removed = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id)); if (added.size || removed.size) void logToGuild(botId, newMember.guild, `Role change for ${newMember.user.tag}: +${added.map(role => role.name).join(", ") || "none"}; -${removed.map(role => role.name).join(", ") || "none"}.`, undefined, "roles"); });
  client.on(Events.MessageReactionAdd, async (reaction, user) => { if (user.bot || !reaction.message.guild) return; const settings = await getGuildSettings(botId, reaction.message.guild.id); const mapping = settings.reactionRoles.find((r: { messageId: string; emoji: string; roleId: string }) => r.messageId === reaction.message.id && (r.emoji === reaction.emoji.name || r.emoji === reaction.emoji.toString())); if (!mapping) return; const member = await reaction.message.guild.members.fetch(user.id).catch(() => null); if (member) await member.roles.add(mapping.roleId).catch(() => undefined); });
  client.on(Events.VoiceStateUpdate, async (oldState, newState) => { const settings = await getGuildSettings(botId, newState.guild.id); const joiningMember = newState.member;     if (oldState.channelId !== newState.channelId && joiningMember?.user) { const action = oldState.channelId && newState.channelId ? "moved" : newState.channelId ? "joined" : "left"; const currentChannel = newState.channel ?? oldState.channel; void logToGuild(botId, newState.guild, "", buildVoiceLogEmbed({ memberName: joiningMember.user.tag, avatarUrl: joiningMember.user.displayAvatarURL(), action, channelName: currentChannel?.name, channelId: newState.channelId ?? oldState.channelId ?? undefined, fromChannelName: oldState.channel?.name, fromChannelId: oldState.channelId ?? undefined, userId: joiningMember.id }), "voice"); } if (newState.channelId === settings.joinToCreateHubId && shouldCreateTemporaryVoiceRoom(joiningMember) && joiningMember) { const channel = await newState.guild.channels.create({ name: `${joiningMember.user.username}'s room`, type: ChannelType.GuildVoice, parent: settings.joinToCreateCategoryId ?? undefined, permissionOverwrites: [{ id: joiningMember.id, allow: [PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels] }] }); const set = tempVoiceChannels.get(newState.guild.id) ?? new Set<string>(); set.add(channel.id); tempVoiceChannels.set(newState.guild.id, set); await newState.setChannel(channel); } if (oldState.channelId && tempVoiceChannels.get(oldState.guild.id)?.has(oldState.channelId)) { const channel = oldState.guild.channels.cache.get(oldState.channelId); if (channel?.isVoiceBased() && channel.members.size === 0) { await channel.delete("Temporary voice channel empty").catch(() => undefined); tempVoiceChannels.get(oldState.guild.id)?.delete(oldState.channelId); } } });
}
