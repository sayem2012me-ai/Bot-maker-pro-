import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import type { GuildFeatureSettings } from "./featureStore";
import { normalizeBotName } from "./branding";

type SetupKind = "welcome" | "leave" | "media";

function button(customId: string, label: string, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
}

function setupPayload(
  kind: SetupKind,
  settings: GuildFeatureSettings,
  guildName: string,
  ownerId: string,
  iconUrl?: string,
  botName?: string,
) {
  const name = normalizeBotName(botName);
  const labels: Record<SetupKind, string> = {
    welcome: "Welcome Messages",
    leave: "Leave Messages",
    media: "Media Lock",
  };
  const status = kind === "welcome"
    ? `Channel: ${settings.welcomeChannelId ? `<#${settings.welcomeChannelId}>` : "not set"}\nMessage: ${settings.welcomeMessage || "not set"}`
    : kind === "leave"
      ? `Channel: ${settings.leaveChannelId ? `<#${settings.leaveChannelId}>` : "not set"}\nMessage: ${settings.leaveMessage || "not set"}`
      : `Locked channels: ${settings.mediaLockChannelIds.length ? settings.mediaLockChannelIds.map((id: string) => `<#${id}>`).join(", ") : "none"}`;
  const embed = new EmbedBuilder()
    .setColor(kind === "media" ? 0x5865f2 : 0x57f287)
    .setTitle(`${labels[kind]} · ${guildName}`)
    .setDescription(`${status}\n\nConfigured by ${name}. Use the buttons below to manage this server's settings.`)
    .setFooter({ text: `${name} · Server setup` });
  if (iconUrl) embed.setThumbnail(iconUrl);
  const buttons = kind === "media"
    ? [
        button(`setup-dashboard:${kind}:channel:${ownerId}`, "Select channels"),
        button(`setup-dashboard:${kind}:toggle:${ownerId}`, "Toggle this channel"),
        button(`setup-dashboard:${kind}:status:${ownerId}`, "Refresh"),
        button(`setup-dashboard:${kind}:bypass:${ownerId}`, "Bypass help"),
        button(`setup-dashboard:${kind}:close:${ownerId}`, "Close", ButtonStyle.Danger),
      ]
    : [
        button(`setup-dashboard:${kind}:channel:${ownerId}`, "Set channel"),
        button(`setup-dashboard:${kind}:message:${ownerId}`, "Edit message"),
        ...(kind === "welcome" ? [button(`setup-dashboard:${kind}:display:${ownerId}`, "Toggle display")] : []),
        button(`setup-dashboard:${kind}:test:${ownerId}`, "Send test"),
        button(`setup-dashboard:${kind}:close:${ownerId}`, "Close", ButtonStyle.Danger),
      ];
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)],
  };
}

export function welcomeSetupPayload(settings: GuildFeatureSettings, guildName: string, ownerId: string, iconUrl?: string, botName?: string) {
  return setupPayload("welcome", settings, guildName, ownerId, iconUrl, botName);
}
export function leaveSetupPayload(settings: GuildFeatureSettings, guildName: string, ownerId: string, iconUrl?: string, botName?: string) {
  return setupPayload("leave", settings, guildName, ownerId, iconUrl, botName);
}
export function mediaSetupPayload(settings: GuildFeatureSettings, guildName: string, ownerId: string, iconUrl?: string, botName?: string) {
  return setupPayload("media", settings, guildName, ownerId, iconUrl, botName);
}

export function setupChannelSelect(kind: SetupKind, ownerId: string) {
  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(`setup-dashboard-channel:${kind}:${ownerId}`)
    .setPlaceholder(`Select the ${kind} channel`)
    .setChannelTypes(ChannelType.GuildText)
    .setMinValues(1)
    .setMaxValues(1);
  return [new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(menu)];
}

export function setupMessageModal(kind: "welcome" | "leave", ownerId: string) {
  const current = kind === "welcome" ? "Welcome {user} to {server}!" : "{username} has left {server}.";
  const input = new TextInputBuilder()
    .setCustomId("message")
    .setLabel(`${kind === "welcome" ? "Welcome" : "Leave"} message template`)
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1000)
    .setRequired(true)
    .setPlaceholder(current);
  return new ModalBuilder()
    .setCustomId(`setup-dashboard-modal:${kind}:${ownerId}`)
    .setTitle(`${kind === "welcome" ? "Welcome" : "Leave"} message`)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

export function autoroleSetupPayload(guildName: string, ownerId: string, roleIds: string[]) {
  const menu = new RoleSelectMenuBuilder()
    .setCustomId(`autorole-setup:human:${ownerId}`)
    .setPlaceholder("Choose roles to assign to new members")
    .setMinValues(0)
    .setMaxValues(10);
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`Autorole Setup · ${guildName}`)
    .setDescription(`Selected roles: ${roleIds.length ? roleIds.map((id) => `<@&${id}>`).join(", ") : "none"}\nChoose up to 10 roles, then review before saving.`);
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(menu),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button(`autorole-setup:next:${ownerId}`, "Review", ButtonStyle.Primary),
        button(`autorole-setup:cancel:${ownerId}`, "Cancel", ButtonStyle.Danger),
      ),
    ],
  };
}

export function autoroleReviewPayload(guildName: string, ownerId: string, roleIds: string[]) {
  return {
    embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(`Review Autoroles · ${guildName}`).setDescription(roleIds.length ? roleIds.map((id) => `• <@&${id}>`).join("\n") : "No roles selected.")],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
      button(`autorole-setup:save:${ownerId}`, "Save", ButtonStyle.Success),
      button(`autorole-setup:cancel:${ownerId}`, "Cancel", ButtonStyle.Danger),
    )],
  };
}
