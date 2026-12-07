import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type Guild,
} from "discord.js";
import { getGuildSettings, updateGuildSettings, type GuildFeatureSettings } from "./featureStore";
import { getSiteConfig } from "./db";
import {
  createOrGetTicket,
  getTicketByChannel,
  listGuildTickets,
  saveTicketPanelMessageId,
  type BotTicketRow,
} from "./ticketStore";
import { DEFAULT_BOT_NAME, brandEmbedJson, normalizeBotName } from "./branding";

const TICKET_LIST_PAGE_SIZE = 5;

export function formatTicketNumber(ticketId: number) {
  return `#${String(ticketId).padStart(4, "0")}`;
}

export function ticketCloseComponents(ticketId: number, disabled = false) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket:close:${ticketId}`)
        .setLabel(disabled ? "Ticket Closed" : "Close Ticket")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(disabled),
    ),
  ];
}

export function ticketStatusEmbed(ticket: BotTicketRow, status = ticket.status) {
  const openedAt = Math.floor(ticket.createdAt.getTime() / 1000);
  const closedAt = ticket.closedAt ? Math.floor(ticket.closedAt.getTime() / 1000) : null;
  return new EmbedBuilder()
    .setColor(status === "open" ? 0x5865f2 : 0x747f8d)
    .setTitle(`🎫 Ticket ${formatTicketNumber(ticket.id)} · ${ticket.categoryName}`)
    .setDescription(ticket.welcomeMessage || `Support request from <@${ticket.creatorId}>.`)
    .addFields(
      { name: "Created by", value: `<@${ticket.creatorId}>`, inline: true },
      { name: "Created", value: `<t:${openedAt}:F>`, inline: true },
      { name: "Status", value: status === "open" ? "🟢 Open" : "⚫ Closed", inline: true },
      ...(closedAt ? [{ name: "Closed", value: `<t:${closedAt}:F>`, inline: true }] : []),
    )
    .setFooter({ text: `Ticket ID: ${ticket.id}` });
}

export async function buildTicketListPayload(botId: number, guildId: string, requestedPage = 0) {
  const { tickets, total, page, pageCount } = await listGuildTickets(
    botId,
    guildId,
    requestedPage,
    TICKET_LIST_PAGE_SIZE,
  );
  const config = await getSiteConfig(botId);
  const botName = normalizeBotName(config.botName || DEFAULT_BOT_NAME);
  const embed = EmbedBuilder.from(
    brandEmbedJson(
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("🎫 Ticket List")
        .setDescription(
          total === 0
            ? "No tickets have been created yet."
            : `Showing ${tickets.length} of ${total} tickets · Page ${page + 1} of ${pageCount}`,
        )
        .setFooter({ text: `${botName} · Newest tickets first` })
        .setTimestamp(),
      botName,
    ) as any,
  );

  for (const ticket of tickets) {
    const createdAt = Math.floor(ticket.createdAt.getTime() / 1000);
    const closedAt = ticket.closedAt ? Math.floor(ticket.closedAt.getTime() / 1000) : null;
    embed.addFields({
      name: `${formatTicketNumber(ticket.id)} · ${ticket.categoryName}`,
      value: [
        `Creator: <@${ticket.creatorId}>`,
        `Channel: <#${ticket.channelId}>`,
        `Created: <t:${createdAt}:F>`,
        `Status: ${ticket.status === "open" ? "🟢 Open" : `⚫ Closed${closedAt ? ` · <t:${closedAt}:R>` : ""}`}`,
      ].join("\n"),
      inline: false,
    });
  }

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  if (tickets.length > 0) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        tickets.map((ticket) =>
          new ButtonBuilder()
            .setCustomId(
              `ticket:list:${ticket.status === "open" ? "join" : "reopen"}:${ticket.id}:${page}`,
            )
            .setLabel(`${ticket.status === "open" ? "Join" : "Reopen"} ${formatTicketNumber(ticket.id)}`)
            .setStyle(ticket.status === "open" ? ButtonStyle.Primary : ButtonStyle.Success),
        ),
      ),
    );
  }
  if (pageCount > 1) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`ticket:list:page:${page - 1}`)
          .setLabel("Previous")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page <= 0),
        new ButtonBuilder()
          .setCustomId(`ticket:list:page:${page + 1}`)
          .setLabel("Next")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page >= pageCount - 1),
      ),
    );
  }

  return { embeds: [embed], components: rows };
}

export async function trackExistingTickets(guild: Guild, botId: number, settings?: GuildFeatureSettings) {
  const currentSettings = settings ?? (await getGuildSettings(botId, guild.id));
  const channels = await guild.channels.fetch().catch(() => null);
  const source = channels?.values() ?? guild.channels.cache.values();
  for (const channel of source) {
    if (!channel?.isTextBased() || !("topic" in channel) || !channel.topic) continue;
    const ownerId = channel.topic.match(/(?:^|;)ticket-owner:(\d+)/)?.[1];
    if (!ownerId) continue;
    const categoryId = channel.topic.match(/(?:^|;)ticket-category:([^;]+)/)?.[1] ?? "support";
    const category = currentSettings.ticketCategories.find((item: any) => item.id === categoryId);
    const isClosed = channel.name.startsWith("closed-");
    await createOrGetTicket({
      botId,
      guildId: guild.id,
      channelId: channel.id,
      creatorId: ownerId,
      creatorName: guild.members.cache.get(ownerId)?.user.username ?? ownerId,
      categoryId,
      categoryName: category?.name ?? "Support",
      welcomeMessage: category?.welcomeMessage ?? `Support ticket created by <@${ownerId}>.`,
      createdAt: new Date(channel.createdTimestamp),
      status: isClosed ? "closed" : "open",
      closedAt: isClosed ? new Date(channel.createdTimestamp) : null,
    });
  }
}

async function editOrCreateTicketListMessage(guild: Guild, botId: number, channelId: string) {
  const settings = await getGuildSettings(botId, guild.id);
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.() || !("send" in channel) || !("messages" in channel)) {
    throw new Error("Choose a text channel where the bot can view and send messages.");
  }

  const payload = await buildTicketListPayload(botId, guild.id);
  let message =
    settings.ticketListChannelId === channelId && settings.ticketListMessageId
      ? await channel.messages.fetch(settings.ticketListMessageId).catch(() => null)
      : null;
  if (message) {
    await message.edit(payload);
  } else {
    message = await channel.send(payload);
  }

  if (
    settings.ticketListChannelId &&
    settings.ticketListMessageId &&
    settings.ticketListChannelId !== channelId
  ) {
    const oldChannel = await guild.channels.fetch(settings.ticketListChannelId).catch(() => null);
    if (oldChannel?.isTextBased?.() && "messages" in oldChannel) {
      const oldMessage = await oldChannel.messages.fetch(settings.ticketListMessageId).catch(() => null);
      await oldMessage
        ?.edit({
          content: `The ticket list moved to <#${channelId}>.`,
          embeds: [],
          components: [],
        })
        .catch(() => undefined);
    }
  }

  await updateGuildSettings(botId, guild.id, {
    ticketListChannelId: channelId,
    ticketListMessageId: message.id,
  });
  return message;
}

export async function deployTicketListPanel(guild: Guild, botId: number, channelId: string) {
  await trackExistingTickets(guild, botId);
  return editOrCreateTicketListMessage(guild, botId, channelId);
}

export async function refreshTicketListPanel(guild: Guild, botId: number, page = 0) {
  const settings = await getGuildSettings(botId, guild.id);
  if (!settings.ticketListChannelId) return false;

  const channel = await guild.channels.fetch(settings.ticketListChannelId).catch(() => null);
  if (!channel?.isTextBased?.() || !("send" in channel) || !("messages" in channel)) return false;
  const payload = await buildTicketListPayload(botId, guild.id, page);
  const existingMessage = settings.ticketListMessageId
    ? await channel.messages.fetch(settings.ticketListMessageId).catch(() => null)
    : null;
  const message = existingMessage ? await existingMessage.edit(payload) : await channel.send(payload);
  if (!existingMessage) {
    await updateGuildSettings(botId, guild.id, {
      ticketListChannelId: settings.ticketListChannelId,
      ticketListMessageId: message.id,
    });
  }
  return true;
}

export async function restoreTicketListPanel(guild: Guild, botId: number) {
  const settings = await getGuildSettings(botId, guild.id);
  if (!settings.ticketListChannelId) return;
  await trackExistingTickets(guild, botId, settings);
  await editOrCreateTicketListMessage(guild, botId, settings.ticketListChannelId);
}

export async function getOrTrackTicketForChannel(
  guild: Guild,
  botId: number,
  channel: { id: string; name: string; topic?: string | null; createdTimestamp: number },
  creatorId: string,
  creatorName: string,
  categoryId: string,
  categoryName: string,
  welcomeMessage: string,
) {
  const existing = await getTicketByChannel(botId, guild.id, channel.id);
  if (existing) return existing;
  return createOrGetTicket({
    botId,
    guildId: guild.id,
    channelId: channel.id,
    creatorId,
    creatorName,
    categoryId,
    categoryName,
    welcomeMessage,
    createdAt: new Date(channel.createdTimestamp),
    status: channel.name.startsWith("closed-") ? "closed" : "open",
  });
}

export async function persistTicketPanelMessage(ticket: BotTicketRow, messageId: string) {
  await saveTicketPanelMessageId(ticket.botId, ticket.guildId, ticket.channelId, messageId);
}
