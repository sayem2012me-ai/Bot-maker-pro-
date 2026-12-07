import { generateOpenRouterReply } from "../openrouter";
import { currentBotCommandContext, getBotById } from "../db";

type LlmMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export async function invokeLLM(input: {
  model?: string;
  messages: LlmMessage[];
  maxTokens?: number;
}) {
  const context = currentBotCommandContext();
  if (!context) throw new Error("AI command context is unavailable for this bot.");
  const bot = await getBotById(context.botId);
  if (!bot?.openRouterApiKey) throw new Error("This bot does not have an AI provider configured.");

  const systemPrompt = input.messages.find((message) => message.role === "system")?.content ?? "";
  const history = input.messages
    .filter((message) => message.role !== "system")
    .map((message) => ({ role: message.role as "user" | "assistant", content: message.content }));
  const reply = await generateOpenRouterReply(
    bot.openRouterApiKey,
    input.model || bot.openRouterModel,
    `${systemPrompt}\n\nThe bot's configured name is ${JSON.stringify(bot.name)}. Identify yourself with this name when relevant.`,
    history,
  );
  return { choices: [{ message: { content: reply } }] };
}
