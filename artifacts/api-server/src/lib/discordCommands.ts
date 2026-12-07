import {
  type Client,
  type Guild,
  type GuildMember,
  type Message,
  type Role,
  type TextChannel,
  type ForumChannel,
  type CategoryChannel,
  type AnyThreadChannel,
  ChannelType,
  PermissionFlagsBits,
  GuildMemberFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import { logger } from "./logger";

// Admin permission integer for the invite URL.
export const ADMIN_PERMISSIONS = "8";

// Bitfield used when registering the bot via Discord OAuth.
export const INVITE_PERMISSIONS = PermissionFlagsBits.Administrator;

export const slashCommands = [
  new SlashCommandBuilder()
    .setName("ban")
    .setDescription("Ban a member from the server")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to ban").setRequired(true),
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason for the ban").setRequired(false),
    )
    .addNumberOption((opt) =>
      opt.setName("days").setDescription("Days of messages to delete (0-7)").setRequired(false),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("unban")
    .setDescription("Unban a user by ID")
    .addStringOption((opt) =>
      opt.setName("userid").setDescription("User ID to unban").setRequired(true),
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason").setRequired(false),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Kick a member from the server")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to kick").setRequired(true),
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason").setRequired(false),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("timeout")
    .setDescription("Timeout a member for a period of time")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User to timeout").setRequired(true),
    )
    .addNumberOption((opt) =>
      opt.setName("minutes").setDescription("Minutes").setRequired(true),
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason").setRequired(false),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("untimeout")
    .setDescription("Remove timeout from a member")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User").setRequired(true),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("purge")
    .setDescription("Delete a number of messages from the current channel")
    .addNumberOption((opt) =>
      opt.setName("amount").setDescription("Number of messages (1-100)").setRequired(true),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("channel")
    .setDescription("Create or manage a channel")
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create a channel")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Channel name").setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("type")
            .setDescription("Channel type")
            .addChoices(
              { name: "Text", value: "text" },
              { name: "Voice", value: "voice" },
              { name: "Forum", value: "forum" },
              { name: "Category", value: "category" },
              { name: "Announcement", value: "announcement" },
            )
            .setRequired(false),
        )
        .addStringOption((opt) =>
          opt.setName("category").setDescription("Category ID").setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("delete")
        .setDescription("Delete a channel by name or ID")
        .addStringOption((opt) =>
          opt.setName("target").setDescription("Channel name or ID").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("reason").setDescription("Reason").setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("rename")
        .setDescription("Rename a channel")
        .addStringOption((opt) =>
          opt.setName("target").setDescription("Channel name or ID").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("name").setDescription("New name").setRequired(true),
        ),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("role")
    .setDescription("Create or manage a role")
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create a role")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Role name").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("color").setDescription("Hex color").setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("delete")
        .setDescription("Delete a role")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Role name or ID").setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("give")
        .setDescription("Give a role to a member")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("User").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Role name or ID").setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Remove a role from a member")
        .addUserOption((opt) =>
          opt.setName("user").setDescription("User").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("role").setDescription("Role name or ID").setRequired(true),
        ),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("thread")
    .setDescription("Create or manage a thread")
    .addSubcommand((sub) =>
      sub
        .setName("create")
        .setDescription("Create a thread from the current channel")
        .addStringOption((opt) =>
          opt.setName("name").setDescription("Thread name").setRequired(true),
        )
        .addStringOption((opt) =>
          opt
            .setName("type")
            .setDescription("Thread type")
            .addChoices(
              { name: "Public", value: "public" },
              { name: "Private", value: "private" },
            )
            .setRequired(false),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("delete")
        .setDescription("Delete a thread by name or ID")
        .addStringOption((opt) =>
          opt.setName("target").setDescription("Thread name or ID").setRequired(true),
        ),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageThreads)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("slowmode")
    .setDescription("Set slowmode in the current channel")
    .addNumberOption((opt) =>
      opt.setName("seconds").setDescription("Seconds (0 to disable)").setRequired(true),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .toJSON(),
  new SlashCommandBuilder()
    .setName("nick")
    .setDescription("Change a member's nickname")
    .addUserOption((opt) =>
      opt.setName("user").setDescription("User").setRequired(true),
    )
    .addStringOption((opt) =>
      opt.setName("nickname").setDescription("New nickname (empty to reset)").setRequired(false),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
    .toJSON(),
];

export async function registerSlashCommands(
  client: Client,
  guildId?: string,
  commandPayloads: RESTPostAPIChatInputApplicationCommandsJSONBody[] =
    slashCommands as unknown as RESTPostAPIChatInputApplicationCommandsJSONBody[],
) {
  try {
    if (!client.application) return;
    const commands = commandPayloads;
    if (guildId) {
      const guild = await client.guilds.fetch(guildId);
      await guild.commands.set(commands);
      logger.info({ guildId, count: commands.length }, "Registered guild slash commands");
    } else {
      await client.application.commands.set(commands);
      logger.info({ count: commands.length }, "Registered global slash commands");
    }
  } catch (err) {
    logger.error({ err }, "Failed to register slash commands");
  }
}

export async function handleSlashCommand(interaction: ChatInputCommandInteraction) {
  try {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: "This command can only be used in a server.", ephemeral: true });
      return;
    }

    const member = interaction.member as GuildMember;
    if (!member) {
      await interaction.reply({ content: "Could not identify you.", ephemeral: true });
      return;
    }

    switch (interaction.commandName) {
      case "ban": {
        const targetUser = interaction.options.getUser("user", true);
        const reason = interaction.options.getString("reason") || "No reason";
        const days = interaction.options.getNumber("days") ?? 0;
        const target = await guild.members.fetch(targetUser.id).catch(() => null);
        if (target) {
          await target.ban({ deleteMessageDays: Math.min(7, Math.max(0, days)), reason });
        } else {
          await guild.bans.create(targetUser.id, { deleteMessageDays: Math.min(7, Math.max(0, days)), reason });
        }
        await interaction.reply({ content: `Banned ${targetUser.tag}.`, ephemeral: true });
        break;
      }
      case "unban": {
        const userId = interaction.options.getString("userid", true);
        const reason = interaction.options.getString("reason") || "No reason";
        await guild.bans.remove(userId, reason);
        await interaction.reply({ content: `Unbanned user ID ${userId}.`, ephemeral: true });
        break;
      }
      case "kick": {
        const targetUser = interaction.options.getUser("user", true);
        const reason = interaction.options.getString("reason") || "No reason";
        const target = await guild.members.fetch(targetUser.id);
        await target.kick(reason);
        await interaction.reply({ content: `Kicked ${targetUser.tag}.`, ephemeral: true });
        break;
      }
      case "timeout": {
        const targetUser = interaction.options.getUser("user", true);
        const minutes = interaction.options.getNumber("minutes", true);
        const reason = interaction.options.getString("reason") || "No reason";
        const target = await guild.members.fetch(targetUser.id);
        await target.timeout(minutes * 60_000, reason);
        await interaction.reply({ content: `Timed out ${targetUser.tag} for ${minutes} minutes.`, ephemeral: true });
        break;
      }
      case "untimeout": {
        const targetUser = interaction.options.getUser("user", true);
        const target = await guild.members.fetch(targetUser.id);
        await target.timeout(null);
        await interaction.reply({ content: `Removed timeout from ${targetUser.tag}.`, ephemeral: true });
        break;
      }
      case "purge": {
        const amount = Math.min(100, Math.max(1, interaction.options.getNumber("amount", true)));
        const channel = interaction.channel;
        if (!channel || !channel.isTextBased()) {
          await interaction.reply({ content: "Cannot purge here.", ephemeral: true });
          return;
        }
        const messages = await channel.messages.fetch({ limit: amount });
        await (channel as TextChannel).bulkDelete(messages, true);
        await interaction.reply({ content: `Deleted ${messages.size} messages.`, ephemeral: true });
        break;
      }
      case "channel": {
        const sub = interaction.options.getSubcommand(true);
        if (sub === "create") {
          const name = interaction.options.getString("name", true);
          const type = interaction.options.getString("type") || "text";
          const categoryId = interaction.options.getString("category");
          const channelType =
            type === "voice" ? ChannelType.GuildVoice :
            type === "forum" ? ChannelType.GuildForum :
            type === "category" ? ChannelType.GuildCategory :
            type === "announcement" ? ChannelType.GuildAnnouncement :
            ChannelType.GuildText;
          const channel = await guild.channels.create({
            name,
            type: channelType,
            parent: categoryId || undefined,
          });
          await interaction.reply({ content: `Created ${channel.name}.`, ephemeral: true });
        } else if (sub === "delete") {
          const target = interaction.options.getString("target", true);
          const reason = interaction.options.getString("reason") || "No reason";
          const channel = guild.channels.cache.find((c) => c.id === target || c.name === target);
          if (!channel) {
            await interaction.reply({ content: "Channel not found.", ephemeral: true });
            return;
          }
          await channel.delete(reason);
          await interaction.reply({ content: "Channel deleted.", ephemeral: true });
        } else if (sub === "rename") {
          const target = interaction.options.getString("target", true);
          const newName = interaction.options.getString("name", true);
          const channel = guild.channels.cache.find((c) => c.id === target || c.name === target);
          if (!channel) {
            await interaction.reply({ content: "Channel not found.", ephemeral: true });
            return;
          }
          await channel.setName(newName);
          await interaction.reply({ content: `Renamed channel to ${newName}.`, ephemeral: true });
        }
        break;
      }
      case "role": {
        const sub = interaction.options.getSubcommand(true);
        if (sub === "create") {
          const name = interaction.options.getString("name", true);
          const color = interaction.options.getString("color");
          const role = await guild.roles.create({
            name,
            color: (color as `#${string}`) ?? undefined,
          });
          await interaction.reply({ content: `Created role ${role.name}.`, ephemeral: true });
        } else if (sub === "delete") {
          const name = interaction.options.getString("name", true);
          const role = guild.roles.cache.find((r) => r.id === name || r.name === name);
          if (!role) {
            await interaction.reply({ content: "Role not found.", ephemeral: true });
            return;
          }
          await role.delete();
          await interaction.reply({ content: "Role deleted.", ephemeral: true });
        } else if (sub === "give") {
          const targetUser = interaction.options.getUser("user", true);
          const roleName = interaction.options.getString("role", true);
          const target = await guild.members.fetch(targetUser.id);
          const role = guild.roles.cache.find((r) => r.id === roleName || r.name === roleName);
          if (!role) {
            await interaction.reply({ content: "Role not found.", ephemeral: true });
            return;
          }
          await target.roles.add(role);
          await interaction.reply({ content: `Gave ${role.name} to ${targetUser.tag}.`, ephemeral: true });
        } else if (sub === "remove") {
          const targetUser = interaction.options.getUser("user", true);
          const roleName = interaction.options.getString("role", true);
          const target = await guild.members.fetch(targetUser.id);
          const role = guild.roles.cache.find((r) => r.id === roleName || r.name === roleName);
          if (!role) {
            await interaction.reply({ content: "Role not found.", ephemeral: true });
            return;
          }
          await target.roles.remove(role);
          await interaction.reply({ content: `Removed ${role.name} from ${targetUser.tag}.`, ephemeral: true });
        }
        break;
      }
      case "thread": {
        const sub = interaction.options.getSubcommand(true);
        if (sub === "create") {
          const name = interaction.options.getString("name", true);
          const type = interaction.options.getString("type") || "public";
          const channel = interaction.channel;
          if (!channel || !channel.isTextBased() || channel.isDMBased()) {
            await interaction.reply({ content: "Threads can only be created in server channels.", ephemeral: true });
            return;
          }
          const threadType = type === "private" ? ChannelType.PrivateThread : ChannelType.PublicThread;
          const thread = await (channel as TextChannel).threads.create({ name, type: threadType });
          await interaction.reply({ content: `Created thread ${thread.name}.`, ephemeral: true });
        } else if (sub === "delete") {
          const target = interaction.options.getString("target", true);
          const channel = interaction.channel;
          if (!channel || !channel.isTextBased() || channel.isDMBased()) {
            await interaction.reply({ content: "No thread context.", ephemeral: true });
            return;
          }
          if (!("threads" in channel)) {
            await interaction.reply({ content: "Threads are not available in this channel type.", ephemeral: true });
            return;
          }
          const textChannel = channel as TextChannel;
          const thread = textChannel.threads.cache.find((t) => t.id === target || t.name === target);
          if (!thread) {
            await interaction.reply({ content: "Thread not found.", ephemeral: true });
            return;
          }
          await thread.delete();
          await interaction.reply({ content: "Thread deleted.", ephemeral: true });
        }
        break;
      }
      case "slowmode": {
        const seconds = Math.max(0, interaction.options.getNumber("seconds", true));
        const channel = interaction.channel;
        if (!channel || !channel.isTextBased()) {
          await interaction.reply({ content: "Cannot set slowmode here.", ephemeral: true });
          return;
        }
        await (channel as TextChannel).setRateLimitPerUser(seconds);
        await interaction.reply({ content: `Slowmode set to ${seconds} seconds.`, ephemeral: true });
        break;
      }
      case "nick": {
        const targetUser = interaction.options.getUser("user", true);
        const nickname = interaction.options.getString("nickname") || null;
        const target = await guild.members.fetch(targetUser.id);
        await target.setNickname(nickname);
        await interaction.reply({ content: `Nickname updated.`, ephemeral: true });
        break;
      }
      default:
        await interaction.reply({ content: "Unknown command.", ephemeral: true });
    }
  } catch (err) {
    logger.error({ err, command: interaction.commandName }, "Slash command failed");
    try {
      await interaction.reply({ content: "Failed to run that command. Check permissions and try again.", ephemeral: true });
    } catch {
      await interaction.followUp({ content: "Failed to run that command. Check permissions and try again.", ephemeral: true });
    }
  }
}

export function mentionToId(mention: string): string | null {
  const match = mention.match(/^<@!?\d+>$/);
  if (!match) return null;
  return mention.replace(/[^\d]/g, "");
}

export function roleMentionToId(mention: string): string | null {
  const match = mention.match(/^<@&\d+>$/);
  if (!match) return null;
  return mention.replace(/[^\d]/g, "");
}

export function parseDuration(text: string): number | null {
  const match = text.match(/(\d+)\s*(m|min|minute|minutes|h|hour|hours|d|day|days)/i);
  if (!match) return null;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase()[0];
  if (unit === "m") return value * 60_000;
  if (unit === "h") return value * 60 * 60_000;
  if (unit === "d") return value * 24 * 60 * 60_000;
  return null;
}

export function parseNumber(text: string): number | null {
  const match = text.match(/\d+/);
  return match ? Number(match[0]) : null;
}

export function channelFromName(guild: Guild, name: string) {
  return guild.channels.cache.find((c) => c.id === name || c.name.toLowerCase() === name.toLowerCase());
}

export function roleFromName(guild: Guild, name: string) {
  return guild.roles.cache.find((r) => r.id === name || r.name.toLowerCase() === name.toLowerCase());
}

export function memberFromMention(guild: Guild, mention: string) {
  const id = mentionToId(mention);
  if (id) return guild.members.fetch(id).catch(() => null);
  return Promise.resolve(null);
}
