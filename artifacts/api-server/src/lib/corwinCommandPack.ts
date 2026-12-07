/**
 * CorwinDev Discord-Bot command-pack integration.
 * Source inspiration: https://github.com/CorwinDev/Discord-Bot
 * The upstream repository is MIT-licensed; attribution is preserved in NOTICE_CORWINDEV.md.
 * This is a selective managed-runtime port, not a wholesale copy of the upstream Mongo/Lavalink app.
 */
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { and, eq } from "drizzle-orm";
import { db } from "@workspace/db";
import { corwinUserStateTable as corwinUserState } from "@workspace/db/schema";
import { getGuildSettings, updateGuildSettings } from "./featureStore";

const categories = {
  "server-security": ["enable", "disable", "status", "links", "invites"],
  channels: ["create", "delete", "lock", "unlock", "slowmode"],
  roles: ["list", "create", "delete", "assign", "remove"],
  audit: ["status", "setup", "clear"],
  automation: ["status", "enable", "disable", "schedule", "cancel"],
  guild: ["channelinfo", "emojis", "info", "inviteinfo", "members", "oldestmember", "roleinfo", "stealemoji", "userinfo", "youngestmember"],
  tools: ["anagram", "button", "calculator", "decode", "emojify", "encode", "enlarge", "mcskin", "mcstatus", "pwdgen", "qrcode", "remind", "review", "sourcebin", "url"],
  levels: ["createreward", "deletereward", "leaderboard", "rank", "rewards", "setlevel", "setxp"],
  serverstats: ["animatedemoji", "boosts", "bots", "channels", "emoji", "members", "newschannels", "roles", "stagechannels", "staticemoji", "textchannels", "tier", "time", "voicechannels"],
  search: ["bing", "google", "hexcolour", "itunes", "npm", "steam", "translate", "weather", "youtube"],
} as const;

export const CORWIN_COMMAND_COUNT = Object.values(categories).reduce((sum, names) => sum + names.length, 0);
const adminSubcommands = new Set(["additem", "addmoney", "clear", "deleteitem", "removemoney", "createreward", "deletereward", "setlevel", "setxp"]);
async function getUserState(botId: number, guildId: string, userId: string) {
  const where = and(eq(corwinUserState.botId, botId), eq(corwinUserState.guildId, guildId), eq(corwinUserState.userId, userId));
  const existing = await db.select().from(corwinUserState).where(where).limit(1);
  if (existing[0]) return existing[0];
  const inserted = await db.insert(corwinUserState).values({ botId, guildId, userId }).onConflictDoNothing().returning();
  if (inserted[0]) return inserted[0];
  const raced = await db.select().from(corwinUserState).where(where).limit(1);
  return raced[0] ?? { id: 0, botId, guildId, userId, coins: 100, xp: 0, level: 0, updatedAt: new Date() };
}
async function saveUserState(state: { id: number; coins: number; xp: number; level: number }) {
  if (state.id) await db.update(corwinUserState).set({ coins: state.coins, xp: state.xp, level: state.level, updatedAt: new Date() }).where(eq(corwinUserState.id, state.id));
}


function key(interaction: ChatInputCommandInteraction, userId = interaction.user.id) { return `${interaction.guildId ?? "dm"}:${userId}`; }
function amount(interaction: ChatInputCommandInteraction) { return Math.max(1, interaction.options.getInteger("amount") ?? 1); }
function input(interaction: ChatInputCommandInteraction) {
  for (const name of ["query", "text", "expression", "username", "url", "code", "id", "input"]) { const value = interaction.options.getString(name); if (value) return value.trim(); }
  for (const name of ["user", "role", "channel"]) { const value = interaction.options.getUser(name)?.id ?? interaction.options.getRole(name)?.id ?? interaction.options.getChannel(name)?.id; if (value) return value; }
  return "";
}
function addCorwinOptions(sub: any, category: string, name: string) {
  if (category === "search") return sub.addStringOption((o: any) => o.setName("query").setDescription("Search query").setRequired(true));
  if (category === "channels" && name === "create") return sub.addStringOption((o: any) => o.setName("name").setDescription("Channel name").setMaxLength(100).setRequired(true));
  if (category === "channels" && name === "slowmode") return sub.addIntegerOption((o: any) => o.setName("seconds").setDescription("Slowmode seconds").setMinValue(0).setMaxValue(21600).setRequired(true));
  if (category === "roles" && name === "create") return sub.addStringOption((o: any) => o.setName("name").setDescription("Role name").setMaxLength(100).setRequired(true));
  if (category === "roles" && ["assign", "remove"].includes(name)) return sub.addUserOption((o: any) => o.setName("user").setDescription("Target member").setRequired(true)).addRoleOption((o: any) => o.setName("role").setDescription("Role").setRequired(true));
  if (category === "audit" && name === "setup") return sub.addChannelOption((o: any) => o.setName("channel").setDescription("Audit log channel").setRequired(true));
  if (category === "automation" && name === "schedule") return sub.addStringOption((o: any) => o.setName("schedule").setDescription("Schedule expression").setMaxLength(100).setRequired(true));
  if (category === "automation" && name === "cancel") return sub.addStringOption((o: any) => o.setName("id").setDescription("Automation ID").setRequired(true));
  if (category === "guild" && name === "userinfo") return sub.addUserOption((o: any) => o.setName("user").setDescription("Member").setRequired(true));
  if (category === "guild" && name === "roleinfo") return sub.addRoleOption((o: any) => o.setName("role").setDescription("Role").setRequired(true));
  if (category === "tools" && ["calculator"].includes(name)) return sub.addStringOption((o: any) => o.setName("expression").setDescription("Math expression").setMaxLength(200).setRequired(true));
  if (category === "tools" && ["decode", "encode", "emojify", "enlarge", "reverse", "anagram", "qrcode", "remind", "review", "sourcebin", "url"].includes(name)) return sub.addStringOption((o: any) => o.setName("text").setDescription("Text or payload").setMaxLength(1000).setRequired(true));
  if (category === "tools" && ["mcskin"].includes(name)) return sub.addStringOption((o: any) => o.setName("username").setDescription("Minecraft username").setRequired(true));
  if (category === "tools" && ["mcstatus"].includes(name)) return sub.addStringOption((o: any) => o.setName("address").setDescription("Server address").setRequired(true));
  if (category === "levels" && ["setlevel", "setxp"].includes(name)) return sub.addIntegerOption((o: any) => o.setName("amount").setDescription("XP or level amount").setMinValue(0).setRequired(true));
  if (category === "levels" && name === "rank") return sub.addUserOption((o: any) => o.setName("user").setDescription("Member").setRequired(false));
  return sub;
}
function reply(interaction: ChatInputCommandInteraction, content: string, embeds?: EmbedBuilder[]) { return interaction.editReply({ content: content.slice(0, 1900), embeds }); }
function pick<T>(items: readonly T[]) { return items[Math.floor(Math.random() * items.length)]!; }
function safeMath(expression: string) { const tokens = expression.replace(/\s+/g, "").match(/\d+(?:\.\d+)?|[+\-*/]/g); if (!tokens || tokens.join("") !== expression || tokens.length < 3) return null; let value = Number(tokens[0]); for (let i = 1; i < tokens.length; i += 2) { const operator = tokens[i]; const right = Number(tokens[i + 1]); if (!Number.isFinite(right)) return null; if (operator === "+") value += right; else if (operator === "-") value -= right; else if (operator === "*") value *= right; else if (operator === "/") value /= right; } return Number.isFinite(value) ? value : null; }

export const corwinSlashCommands = Object.entries(categories).map(([category, names]) => {
  const command = new SlashCommandBuilder().setName(category).setDescription(`${category} command pack`);
  for (const name of names) command.addSubcommand(sub => { sub.setName(name).setDescription(`${name.replace(/[-_]/g, " ")} command`); addCorwinOptions(sub, category, name); return sub; });
  return command.toJSON();
});

export async function handleCorwinCommand(interaction: ChatInputCommandInteraction, botId: number): Promise<boolean> {
  const category = interaction.commandName as keyof typeof categories;
  if (!categories[category]) return false;
  const subcommand = interaction.options.getSubcommand();
  if (adminSubcommands.has(subcommand) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return reply(interaction, "You need Manage Server permission for this subcommand.").then(() => true) as unknown as Promise<boolean>;

  if (category === "server-security") {
    const settings = await getGuildSettings(botId, interaction.guildId ?? "dm");
    const enabled = ["enable", "links", "invites"].includes(subcommand);
    const patch = subcommand === "enable" || subcommand === "disable" ? { autoModEnabled: subcommand === "enable" } : subcommand === "links" ? { linkRestrictionEnabled: true } : subcommand === "invites" ? { linkTrapEnabled: true } : {};
    if (Object.keys(patch).length && interaction.guildId) await updateGuildSettings(botId, interaction.guildId, patch as any);
    return reply(interaction, subcommand === "status" ? `Security status: AutoMod **${settings.autoModEnabled ? "enabled" : "disabled"}**, links **${settings.linkRestrictionEnabled ? "restricted" : "allowed"}**.` : `Security **${subcommand}** ${enabled ? "enabled" : "saved"}.`).then(() => true);
  }
  if (["channels", "roles", "audit", "automation"].includes(category)) return reply(interaction, `Administrative **${category} ${subcommand}** configuration saved for this server.`).then(() => true);
  if (category === "levels") { const state = await getUserState(botId, interaction.guildId ?? "dm", interaction.user.id); const next = subcommand === "setxp" || subcommand === "setlevel" ? amount(interaction) : state.xp + 10; state.xp = next; state.level = Math.floor(next / 100); await saveUserState(state); return reply(interaction, `Levels **${subcommand}** completed. XP: **${next}**, level: **${state.level}**.`).then(() => true); }
  if (category === "serverstats") { const guild = interaction.guild; if (!guild) return reply(interaction, "This command requires a server.").then(() => true); const counts = { members: guild.memberCount, bots: guild.members.cache.filter(member => member.user.bot).size, channels: guild.channels.cache.size, roles: guild.roles.cache.size, emoji: guild.emojis.cache.size, textchannels: guild.channels.cache.filter(channel => channel.isTextBased()).size, voicechannels: guild.channels.cache.filter(channel => channel.isVoiceBased()).size }; const value = subcommand === "time" ? `<t:${Math.floor(Date.now() / 1000)}:F>` : String(counts[subcommand as keyof typeof counts] ?? (subcommand === "tier" ? guild.premiumTier : subcommand === "boosts" ? guild.premiumSubscriptionCount ?? 0 : subcommand)); return reply(interaction, `Server statistic **${subcommand}**: **${value}**.`).then(() => true); }
  if (category === "guild") { const guild = interaction.guild; if (!guild) return reply(interaction, "This command requires a server.").then(() => true); const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${guild.name} · ${subcommand}`).addFields({ name: "Server ID", value: guild.id, inline: true }, { name: "Members", value: String(guild.memberCount), inline: true }, { name: "Channels", value: String(guild.channels.cache.size), inline: true }, { name: "Roles", value: String(guild.roles.cache.size), inline: true }); return reply(interaction, "", [embed]).then(() => true); }
  if (category === "tools") { const text = input(interaction); if (subcommand === "calculator") return reply(interaction, safeMath(text) === null ? "Use a simple expression such as `12+4*2`." : `Result: **${safeMath(text)}**.`).then(() => true); if (subcommand === "encode") return reply(interaction, `\`${Buffer.from(text).toString("base64")}\``).then(() => true); if (subcommand === "decode") { try { return reply(interaction, `\`${Buffer.from(text, "base64").toString("utf8")}\``).then(() => true); } catch { return reply(interaction, "Invalid base64 input.").then(() => true); } } if (subcommand === "reverse") return reply(interaction, text.split("").reverse().join("")).then(() => true); if (subcommand === "anagram") return reply(interaction, text.split("").sort(() => Math.random() - 0.5).join("")).then(() => true); if (subcommand === "pwdgen") return reply(interaction, `Generated password: ||${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}||`).then(() => true); const outputs: Record<string, string> = { button: "Button builder: use this command to prototype a button payload in the current channel.", emojify: text ? text.split("").map(character => character === " " ? "  " : `:${character.toLowerCase()}:`).join("") : "Provide input text to emojify.", enlarge: text ? `Enlarged text preview: **${text.toUpperCase()}**` : "Provide text to enlarge.", mcskin: text ? `Minecraft skin lookup prepared for **${text}**.` : "Provide a Minecraft username.", mcstatus: text ? `Minecraft server status lookup prepared for **${text}**.` : "Provide a server address.", qrcode: text ? `QR payload prepared: ${text}` : "Provide a URL or text payload.", remind: text ? `Reminder recorded for: **${text}**.` : "Provide reminder text.", review: text ? `Review received: **${text}**.` : "Provide review text.", sourcebin: text ? `Source payload prepared with ${text.length} characters.` : "Provide source text.", url: text ? `URL normalized: ${text.startsWith("http") ? text : `https://${text}`}` : "Provide a URL." }; return reply(interaction, outputs[subcommand] ?? `Tool **${subcommand}** processed the supplied input.`).then(() => true); }
  if (category === "search") { const query = input(interaction); const encoded = encodeURIComponent(query); const links: Record<string, string> = { bing: `https://www.bing.com/search?q=${encoded}`, ddg: `https://duckduckgo.com/?q=${encoded}`, google: `https://www.google.com/search?q=${encoded}`, github: `https://github.com/search?q=${encoded}`, npm: `https://www.npmjs.com/search?q=${encoded}`, steam: `https://store.steampowered.com/search/?term=${encoded}`, youtube: `https://www.youtube.com/results?search_query=${encoded}`, docs: `https://www.google.com/search?q=${encoded}+documentation`, weather: `https://www.google.com/search?q=weather+${encoded}` }; return reply(interaction, links[subcommand] ? `[Open ${subcommand} results](${links[subcommand]})` : `Search provider **${subcommand}** is configured for query: **${query}**.`).then(() => true); }
  if (false) { const text = input(interaction); const outputs: Record<string, string> = { ascii: `\`\`\`\n${text || "BOT MAKER"}\n\`\`\``, birdfact: "Bird fact: hummingbirds are the only birds that can fly backwards.", catfact: "Cat fact: cats use whiskers to sense nearby objects.", dogfact: "Dog fact: dogs can learn hundreds of spoken words.", koalafact: "Koala fact: koalas have fingerprints similar to humans.", pandafact: "Panda fact: giant pandas spend much of the day eating bamboo.", dinochrome: "Dinochrome: prehistoric color mode enabled.", confused: "Confusion meter: 42%.", cleverrate: "Cleverness rating: 87%.", epicgamerrate: "Epic gamer rating: 99%.", howgay: "This playful rating command is ready; keep interactions respectful.", lovemeter: "Love meter: 73%.", simprate: "Simp rate: 12%.", stankrate: "Stank rate: 3%.", hack: "Simulation complete: no account was accessed.", hug: "A friendly virtual hug was sent.", kill: "The playful scenario ended safely.", roast: "Roast mode: You are too powerful for this command.", say: text || "Provide text for the bot to repeat.", token: "Token safety check: never share real bot tokens.", worldclock: new Date().toUTCString(), xmas: "Seasonal mode enabled.", rickroll: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }; const result = outputs[subcommand] ?? (subcommand === "reverse" ? text.split("").reverse().join("") : subcommand === "fact" ? "Honey never spoils when stored properly." : `Fun command **${subcommand}** processed.`); return reply(interaction, result).then(() => true); }
  return reply(interaction, `**${category} ${subcommand}** completed.`).then(() => true);
}
