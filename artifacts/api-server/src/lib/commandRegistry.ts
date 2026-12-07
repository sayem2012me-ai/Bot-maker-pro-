import { slashCommands } from "./discordCommands";
import { featureSlashCommands } from "./discordFeatures";
import { ultimateSlashCommands } from "./ultimateFeatures";
import { maintenanceSlashCommand } from "./maintenance";
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";

type CommandPayload = RESTPostAPIChatInputApplicationCommandsJSONBody;

function mergeOptions(existing: any[] = [], incoming: any[] = []): any[] {
  const merged = existing.map((option) => ({ ...option }));
  for (const candidate of incoming) {
    const match = merged.find((item) => item.name === candidate.name);
    if (!match) {
      merged.push({ ...candidate });
      continue;
    }
    if (
      match.type === candidate.type &&
      (candidate.type === 1 || candidate.type === 2)
    ) {
      match.options = mergeOptions(match.options ?? [], candidate.options ?? []);
    }
  }
  return merged.sort((left, right) => Number(Boolean(right.required)) - Number(Boolean(left.required)));
}

function mergeCommand(existing: CommandPayload, incoming: CommandPayload): CommandPayload {
  const existingOptions = existing.options ?? [];
  const incomingOptions = incoming.options ?? [];
  const existingHasSubcommands = existingOptions.some((option) => option.type === 1 || option.type === 2);
  const incomingHasSubcommands = incomingOptions.some((option) => option.type === 1 || option.type === 2);
  if (
    existingOptions.length > 0 &&
    incomingOptions.length > 0 &&
    existingHasSubcommands !== incomingHasSubcommands
  ) {
    return { ...existing, options: mergeOptions([], existingOptions) };
  }
  return {
    ...existing,
    options: mergeOptions(existingOptions, incomingOptions),
  };
}

function validateCommandOptions(commandName: string, options: any[] = [], parent = commandName): void {
  const names = new Set<string>();
  let optionalSeen = false;
  const containsSubcommands = options.some((option) => option.type === 1 || option.type === 2);
  if (containsSubcommands && options.some((option) => option.type !== 1 && option.type !== 2)) {
    throw new Error(`Discord command "${commandName}" mixes subcommands with regular options at ${parent}.`);
  }
  for (const option of options) {
    if (names.has(option.name)) {
      throw new Error(`Discord command "${commandName}" has duplicate option "${option.name}" at ${parent}.`);
    }
    names.add(option.name);
    if (option.required) {
      if (optionalSeen) {
        throw new Error(`Discord command "${commandName}" places required options after optional options at ${parent}.`);
      }
    } else {
      optionalSeen = true;
    }
    if (option.type === 1 || option.type === 2) {
      validateCommandOptions(commandName, option.options ?? [], `${parent}/${option.name}`);
    }
  }
}

export function buildDiscordCommandRegistry(botMode: "ai" | "commands" | "all"): CommandPayload[] {
  const sourceCommands: CommandPayload[] = [
    ...(slashCommands as unknown as CommandPayload[]),
    ...(featureSlashCommands as unknown as CommandPayload[]),
    ...(ultimateSlashCommands as unknown as CommandPayload[]),
    maintenanceSlashCommand.toJSON() as unknown as CommandPayload,
  ];
  const byName = new Map<string, CommandPayload>();
  for (const command of sourceCommands) {
    const existing = byName.get(command.name);
    byName.set(
      command.name,
      existing
        ? mergeCommand(existing, command)
        : { ...command, options: mergeOptions([], command.options ?? []) },
    );
  }
  if (botMode === "commands") byName.delete("ask");
  const commands = [...byName.values()];
  for (const command of commands) validateCommandOptions(command.name, command.options ?? []);
  if (commands.length > 100) {
    throw new Error(`Discord supports at most 100 slash commands per bot; this registry contains ${commands.length}.`);
  }
  return commands;
}
