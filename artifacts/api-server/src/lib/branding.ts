export const DEFAULT_BOT_NAME = "Bot";

export function normalizeBotName(value?: string | null): string {
  const name = value?.trim();
  return name ? name.slice(0, 120) : DEFAULT_BOT_NAME;
}

export function replaceBotBranding(value: unknown, botName: string): unknown {
  if (typeof value === "string") return value.replace(/deythron|corwindev/gi, botName);
  if (Array.isArray(value)) return value.map(item => replaceBotBranding(item, botName));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceBotBranding(item, botName)]));
  return value;
}

export function brandText(value: string, botName: string): string {
  return String(replaceBotBranding(value, botName));
}

export function brandEmbedJson(embed: { toJSON: () => unknown }, botName: string): unknown {
  return replaceBotBranding(embed.toJSON(), botName);
}
