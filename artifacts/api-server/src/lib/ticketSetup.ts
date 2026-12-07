import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import type { GuildFeatureSettings } from "./featureStore";
import { DEFAULT_BOT_NAME, brandEmbedJson, brandText } from "./branding";

export type TicketSetupDraft = {
  title: string;
  description: string;
  color: number;
  imageUrl?: string;
  thumbnailUrl?: string;
  json?: string;
  targetChannelId: string;
  listChannelId?: string | null;
  showPreviewContent: boolean;
};

const drafts = new Map<string, TicketSetupDraft>();
const key = (botId: number, guildId: string, userId: string) => `${botId}:${guildId}:${userId}`;

export function startTicketSetup(
  botId: number,
  guildId: string,
  userId: string,
  targetChannelId: string,
  settings: GuildFeatureSettings,
  listChannelId?: string | null,
) {
  const draft: TicketSetupDraft = {
    title: settings.ticketPanel.title,
    description: settings.ticketPanel.description,
    color: settings.ticketPanel.color,
    imageUrl: settings.ticketPanel.imageUrl,
    thumbnailUrl: settings.ticketPanel.thumbnailUrl,
    targetChannelId,
    listChannelId: listChannelId ?? settings.ticketListChannelId,
    showPreviewContent: false,
  };
  drafts.set(key(botId, guildId, userId), draft);
  return draft;
}

export function getTicketSetupDraft(botId: number, guildId: string, userId: string) {
  return drafts.get(key(botId, guildId, userId));
}

export function clearTicketSetup(botId: number, guildId: string, userId: string) {
  drafts.delete(key(botId, guildId, userId));
}

const button = (action: string, userId: string, label: string, style = ButtonStyle.Primary) => new ButtonBuilder().setCustomId(`ticket-setup:${action}:${userId}`).setLabel(label).setStyle(style);

export function ticketSetupPayload(userId: string, draft: TicketSetupDraft, botName = DEFAULT_BOT_NAME) {
  const rawPreview = new EmbedBuilder().setColor(draft.color).setTitle(draft.showPreviewContent ? (draft.title || "Ticket Setup") : "Ticket Setup Preview").setDescription(draft.showPreviewContent ? (draft.description || "Configure your ticket panel using the buttons below.") : "Use the buttons below to customize your ticket panel.");
  const preview = EmbedBuilder.from(brandEmbedJson(rawPreview, botName) as any);
  if (draft.imageUrl) preview.setImage(draft.imageUrl);
  if (draft.thumbnailUrl) preview.setThumbnail(draft.thumbnailUrl);
  return {
    content: brandText("Please enter the requested information as prompted. This embed will automatically populate with the information you provide.", botName),
    embeds: [preview],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("title", userId, "Title"), button("description", userId, "Description"), button("color", userId, "Color"), button("channel", userId, "Channel", ButtonStyle.Primary), button("list-channel", userId, "List Channel", ButtonStyle.Secondary)),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("image", userId, "Image", ButtonStyle.Secondary), button("thumbnail", userId, "Thumbnail", ButtonStyle.Secondary), button("json", userId, "JSON", ButtonStyle.Success)),
      new ActionRowBuilder<ButtonBuilder>().addComponents(button("save", userId, "Save & Set Category", ButtonStyle.Success), button("exit", userId, "Exit", ButtonStyle.Danger)),
    ],
  };
}

export function ticketSetupChannelSelect(userId: string, kind: "panel" | "list" = "panel") {
  return [
    new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
      new ChannelSelectMenuBuilder()
        .setCustomId(`ticket-setup-channel:${kind}:${userId}`)
        .setPlaceholder(kind === "list" ? "Choose the ticket list channel" : "Choose the ticket panel channel")
        .setChannelTypes(ChannelType.GuildText)
        .setMinValues(1)
        .setMaxValues(1),
    ),
  ];
}

export function ticketSetupModal(action: string, userId: string) {
  const config: Record<string, { title: string; id: string; label: string; placeholder: string; required?: boolean }> = {
    title: { title: "Ticket Embed Title", id: "value", label: "Title", placeholder: "🤖 DEYTHRON SUPPORT CENTRAL 🤖", required: true },
    description: { title: "Ticket Embed Description", id: "value", label: "Description", placeholder: "Welcome to the Support Center!", required: true },
    color: { title: "Ticket Embed Color", id: "value", label: "Hex color", placeholder: "#7B1FA2", required: true },
    image: { title: "Ticket Embed Image", id: "value", label: "Image URL", placeholder: "https://example.com/banner.png" },
    thumbnail: { title: "Ticket Embed Thumbnail", id: "value", label: "Thumbnail URL", placeholder: "https://example.com/icon.png" },
    json: { title: "Ticket Embed JSON", id: "value", label: "JSON", placeholder: '{"title":"Support","description":"Open a ticket"}', required: true },
  };
  const selected = config[action];
  if (!selected) return null;
  return new ModalBuilder().setCustomId(`ticket-setup-modal:${action}:${userId}`).setTitle(selected.title).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId(selected.id).setLabel(selected.label).setPlaceholder(selected.placeholder).setStyle(TextInputStyle.Paragraph).setRequired(selected.required ?? false).setMaxLength(4000)));
}

export function isTicketSetupUrl(value: string) {
  return !value || /^https?:\/\//i.test(value);
}

export function applyTicketSetupJson(draft: TicketSetupDraft, raw: string) {
  const parsed = JSON.parse(raw) as { title?: unknown; description?: unknown; color?: unknown; image?: unknown; thumbnail?: unknown };
  if (typeof parsed.title === "string") draft.title = parsed.title.slice(0, 256);
  if (typeof parsed.description === "string") draft.description = parsed.description.slice(0, 4000);
  if (typeof parsed.color === "string") draft.color = parseInt(parsed.color.replace(/^#/, ""), 16);
  if (typeof parsed.image === "string") draft.imageUrl = parsed.image;
  if (typeof parsed.thumbnail === "string") draft.thumbnailUrl = parsed.thumbnail;
}
