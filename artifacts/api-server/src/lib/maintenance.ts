import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, PermissionFlagsBits, SlashCommandBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import type { ChatInputCommandInteraction, Guild, GuildMember } from "discord.js";
import { getSiteConfig } from "./db";
import { DEFAULT_BOT_NAME, normalizeBotName } from "./branding";
import { getGuildSettings, updateGuildSettings, type GuildFeatureSettings } from "./featureStore";

const pendingLockdowns = new Map<string, string[]>();
const keyFor = (botId: number, guildId: string, userId: string) => `${botId}:${guildId}:${userId}`;
const theme = (settings: GuildFeatureSettings) => settings.maintenance.themeUrl ? { url: settings.maintenance.themeUrl } : undefined;
const statusDot = (enabled: boolean) => enabled ? "🟢" : "🔴";

function buttons(ownerId: string, settings: GuildFeatureSettings) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`maintenance:toggle:${ownerId}`).setLabel("🛠️ Toggle Maintenance").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`maintenance:auto:${ownerId}`).setLabel("📁 Toggle Auto-Create").setStyle(ButtonStyle.Secondary),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`maintenance:category:${ownerId}`).setLabel("📝 Category Name").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`maintenance:reset:${ownerId}`).setLabel("🧹 Reset All").setStyle(ButtonStyle.Danger),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`maintenance:refresh:${ownerId}`).setLabel("🔄 Refresh").setStyle(ButtonStyle.Primary),
    ),
  ];
}

export function maintenanceConfigPayload(settings: GuildFeatureSettings, guildName: string, ownerId: string, botName = DEFAULT_BOT_NAME) {
  const embed = new EmbedBuilder()
    .setColor(settings.maintenance.enabled ? 0x57f287 : 0x303136)
    .setTitle("⚙️ Maintenance Configuration")
    .setDescription(`**Status:** ${statusDot(settings.maintenance.enabled)} ${settings.maintenance.enabled ? "Active" : "Inactive"}\n**Auto-Create:** ${settings.maintenance.autoCreate ? "Enabled" : "Disabled"}\n**Category:** \`${settings.maintenance.categoryName}\``)
    .addFields({ name: "Server", value: guildName, inline: true }, { name: "Locked Channels", value: String(settings.lockdownChannelIds.filter(id => id !== "*").length), inline: true })
    .setFooter({ text: `${normalizeBotName(botName)} · Maintenance configuration` });
  const image = theme(settings); if (image) embed.setThumbnail(image.url);
  return { embeds: [embed], components: buttons(ownerId, settings) };
}

export function maintenanceLockdownPayload(settings: GuildFeatureSettings, guildName: string, channelIds: string[], skipped: string[], ownerId: string, botName = DEFAULT_BOT_NAME) {
  const embed = new EmbedBuilder()
    .setColor(0xf7d154)
    .setTitle("🔧 Maintenance Lockdown Preview")
    .setDescription(`**${channelIds.length} channels will be secured and hidden from @everyone.**\n\n${skipped.length ? `⚠️ **Skipped Channels (${skipped.length}):**\n${skipped.map(id => `<#${id}>`).join(" ")}\n\n` : ""}Confirm activation to backup permissions and begin lockdown.`)
    .setFooter({ text: `${normalizeBotName(botName)} · ${guildName}` });
  const image = theme(settings); if (image) embed.setThumbnail(image.url);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`maintenance:confirm:${ownerId}`).setLabel("✅ Confirm").setStyle(ButtonStyle.Danger), new ButtonBuilder().setCustomId(`maintenance:cancel:${ownerId}`).setLabel("❌ Cancel").setStyle(ButtonStyle.Secondary))] };
}

export const maintenanceSlashCommand = new SlashCommandBuilder()
  .setName("maintenance").setDescription("Manage server maintenance mode").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(sub => sub.setName("config").setDescription("Open the maintenance configuration panel"))
  .addSubcommand(sub => sub.setName("force-restore").setDescription("Restore permissions for locked channels"))
  .addSubcommand(sub => sub.setName("off").setDescription("Disable maintenance mode and restore channels"))
  .addSubcommand(sub => sub.setName("on").setDescription("Preview and activate maintenance lockdown"))
  .addSubcommand(sub => sub.setName("status").setDescription("View detailed maintenance mode status"))
  .addSubcommandGroup(group => group.setName("theme").setDescription("Manage the maintenance embed theme")
    .addSubcommand(sub => sub.setName("reset").setDescription("Reset the maintenance theme to default"))
    .addSubcommand(sub => sub.setName("upload").setDescription("Set a custom maintenance thumbnail").addAttachmentOption(option => option.setName("image").setDescription("Theme image").setRequired(true))));

async function restoreChannels(guild: Guild, ids: string[]) {
  for (const id of ids.filter(value => value !== "*")) {
    const channel = guild.channels.cache.get(id);
    if (channel && "permissionOverwrites" in channel) await (channel as any).permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null, ViewChannel: null }, "Maintenance permissions restored").catch(() => undefined);
  }
}

async function ensureMaintenanceCategory(guild: Guild, settings: GuildFeatureSettings) {
  if (!settings.maintenance.autoCreate) return null;
  const existing = guild.channels.cache.find(channel => channel.type === 4 && channel.name === settings.maintenance.categoryName);
  if (existing) return existing;
  return guild.channels.create({ name: settings.maintenance.categoryName, type: 4, reason: "Maintenance category auto-create" }).catch(() => null);
}

async function lockChannels(guild: Guild, ids: string[]) {
  for (const id of ids) {
    const channel = guild.channels.cache.get(id);
    if (channel && "permissionOverwrites" in channel) await (channel as any).permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false, ViewChannel: false }, "Maintenance lockdown").catch(() => undefined);
  }
}

export async function handleMaintenanceCommand(interaction: ChatInputCommandInteraction, botId: number) {
  if (interaction.commandName !== "maintenance" || !interaction.guild || !interaction.guildId) return false;
  const guild = interaction.guild;
  const botName = normalizeBotName((await getSiteConfig()).botName);
  const settings = await getGuildSettings(botId, interaction.guildId);
  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand(false);
  if (group === "theme") {
    if (sub === "reset") { const next = await updateGuildSettings(botId, interaction.guildId, { maintenance: { ...settings.maintenance, themeUrl: null } }); await interaction.editReply(maintenanceConfigPayload(next, guild.name, interaction.user.id, botName)); return true; }
    const image = interaction.options.getAttachment("image", true);
    const next = await updateGuildSettings(botId, interaction.guildId, { maintenance: { ...settings.maintenance, themeUrl: image.url } }); await interaction.editReply(maintenanceConfigPayload(next, guild.name, interaction.user.id, botName)); return true;
  }
  if (sub === "config" || sub === "status") { await interaction.editReply(maintenanceConfigPayload(settings, guild.name, interaction.user.id, botName)); return true; }
  if (sub === "on") {
    const category = await ensureMaintenanceCategory(guild, settings);
    const skipped = guild.channels.cache.filter(channel => channel.name.toLowerCase().includes("welcome") || channel.id === interaction.channelId || channel.id === category?.id).map(channel => channel.id);
    const ids = guild.channels.cache.filter(channel => channel.isTextBased() && !skipped.includes(channel.id)).map(channel => channel.id).slice(0, 50);
    pendingLockdowns.set(keyFor(botId, guild.id, interaction.user.id), ids);
    await interaction.editReply(maintenanceLockdownPayload(settings, guild.name, ids, skipped, interaction.user.id, botName)); return true;
  }
  if (sub === "force-restore" || sub === "off") {
    await restoreChannels(guild, settings.lockdownChannelIds);
    const next = await updateGuildSettings(botId, guild.id, { maintenance: { ...settings.maintenance, enabled: false }, lockdownChannelIds: [] });
    await interaction.editReply(maintenanceConfigPayload(next, guild.name, interaction.user.id, botName)); return true;
  }
  return true;
}

export function maintenanceCategoryModal(ownerId: string, current: string) {
  return new ModalBuilder().setCustomId(`maintenance-category:${ownerId}`).setTitle("Maintenance Category").addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("category").setLabel("Category name").setStyle(TextInputStyle.Short).setValue(current).setMaxLength(100).setRequired(true)));
}

export async function handleMaintenanceButton(interaction: any, botId: number) {
  if (!interaction.guild || typeof interaction.customId !== "string" || !interaction.customId.startsWith("maintenance:")) return false;
  const botName = normalizeBotName((await getSiteConfig()).botName);
  const [, action, ownerId] = interaction.customId.split(":");
  if (ownerId !== interaction.user.id) { await interaction.editReply({ content: "This maintenance panel belongs to another moderator." }); return true; }
  const settings = await getGuildSettings(botId, interaction.guild.id);
  if (action === "category") { await interaction.showModal(maintenanceCategoryModal(ownerId, settings.maintenance.categoryName)); return true; }
  if (action === "cancel") { pendingLockdowns.delete(keyFor(botId, interaction.guild.id, ownerId)); await interaction.editReply(maintenanceConfigPayload(settings, interaction.guild.name, ownerId, botName)); return true; }
  if (action === "confirm") { const ids = pendingLockdowns.get(keyFor(botId, interaction.guild.id, ownerId)) ?? []; await lockChannels(interaction.guild, ids); const next = await updateGuildSettings(botId, interaction.guild.id, { maintenance: { ...settings.maintenance, enabled: true }, lockdownChannelIds: ids }); pendingLockdowns.delete(keyFor(botId, interaction.guild.id, ownerId)); await interaction.editReply(maintenanceConfigPayload(next, interaction.guild.name, ownerId, botName)); return true; }
  if (action === "toggle") { if (settings.maintenance.enabled) await restoreChannels(interaction.guild, settings.lockdownChannelIds); const next = await updateGuildSettings(botId, interaction.guild.id, { maintenance: { ...settings.maintenance, enabled: !settings.maintenance.enabled }, lockdownChannelIds: settings.maintenance.enabled ? [] : settings.lockdownChannelIds }); await interaction.editReply(maintenanceConfigPayload(next, interaction.guild.name, ownerId, botName)); return true; }
  if (action === "auto") { const next = await updateGuildSettings(botId, interaction.guild.id, { maintenance: { ...settings.maintenance, autoCreate: !settings.maintenance.autoCreate } }); await interaction.editReply(maintenanceConfigPayload(next, interaction.guild.name, ownerId, botName)); return true; }
  if (action === "reset") { await restoreChannels(interaction.guild, settings.lockdownChannelIds); const next = await updateGuildSettings(botId, interaction.guild.id, { maintenance: { enabled: false, autoCreate: true, categoryName: "Maintenance", themeUrl: null }, lockdownChannelIds: [] }); await interaction.editReply(maintenanceConfigPayload(next, interaction.guild.name, ownerId, botName)); return true; }
  if (action === "refresh") { await interaction.editReply(maintenanceConfigPayload(settings, interaction.guild.name, ownerId, botName)); return true; }
  return true;
}

export async function handleMaintenanceModal(interaction: any, botId: number) {
  if (!interaction.guild || typeof interaction.customId !== "string" || !interaction.customId.startsWith("maintenance-category:")) return false;
  const botName = normalizeBotName((await getSiteConfig()).botName);
  const ownerId = interaction.customId.split(":")[1];
  if (ownerId !== interaction.user.id) { await interaction.editReply({ content: "This maintenance panel belongs to another moderator." }); return true; }
  const settings = await getGuildSettings(botId, interaction.guild.id);
  const categoryName = interaction.fields.getTextInputValue("category").trim();
  const next = await updateGuildSettings(botId, interaction.guild.id, { maintenance: { ...settings.maintenance, categoryName: categoryName || "Maintenance" } });
  await interaction.editReply(maintenanceConfigPayload(next, interaction.guild.name, ownerId, botName)); return true;
}
