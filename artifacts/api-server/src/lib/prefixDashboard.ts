import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import type { GuildFeatureSettings } from "./featureStore";

export function prefixDashboardPayload(settings: GuildFeatureSettings, guildName: string, ownerId: string, botMention: string) {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`Prefix Settings · ${guildName}`)
        .setDescription(`Current prefix: \`${settings.prefix || "!"}\`\nMention shortcut: ${botMention}\n\nChange the prefix for this server without affecting other servers.`)
        .setFooter({ text: "Prefix settings are saved per server." }),
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`prefix-dashboard:manage:${ownerId}`).setLabel("Change prefix").setStyle(ButtonStyle.Primary),
      ),
    ],
  };
}

export function prefixManageModal(ownerId: string, currentPrefix: string) {
  const input = new TextInputBuilder()
    .setCustomId("prefix")
    .setLabel("New server prefix")
    .setStyle(TextInputStyle.Short)
    .setMinLength(1)
    .setMaxLength(5)
    .setRequired(true)
    .setValue(currentPrefix);
  return new ModalBuilder()
    .setCustomId(`prefix-dashboard-modal:${ownerId}`)
    .setTitle("Change server prefix")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}
