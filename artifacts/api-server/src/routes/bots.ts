import { Router, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import {
  CreateBotBody,
  CreateBotResponse,
  ListBotsResponse,
  ListDiscordServerMembersResponse,
  ListDiscordServersResponse,
  GetBotStatusResponse,
  SendDiscordServerMessageBody,
  SendDiscordServerMessageResponse,
  GetDiscordServerMessageJobResponse,
  StartBotResponse,
  StopBotResponse,
  UpdateBotBody,
  UpdateBotResponse,
} from "@workspace/api-zod";
import {
  createBot,
  deleteBot,
  getBotById,
  getUserBots,
  startBot,
  stopBot,
  updateBot,
  listDiscordServers,
  listDiscordServerMembers,
  startDiscordServerMessageJob,
  getDiscordServerMessageJob,
  DiscordManagementError,
} from "../lib/botManager";
import { logger } from "../lib/logger";

const router = Router();

function getUserId(req: Request): string | null {
  return getAuth(req).userId;
}

function requireUserId(req: Request, res: Response): string | null {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return userId;
}

function sendDiscordManagementError(res: Response, err: unknown) {
  if (err instanceof DiscordManagementError) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  if (err instanceof Error) {
    logger.warn({ err }, "Discord management request rejected");
    return res.status(400).json({ error: err.message });
  }

  logger.error({ err }, "Discord management request failed");
  return res.status(500).json({ error: "Discord management request failed" });
}

router.get("/bots", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const bots = await getUserBots(userId);

  const parsed = ListBotsResponse.safeParse({ bots });
  if (!parsed.success) {
    logger.error({ errors: parsed.error.errors }, "Invalid bot list shape");
    return res.status(500).json({ error: "Invalid bot list" });
  }

  return res.json(parsed.data);
});

router.post("/bots", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const parsed = CreateBotBody.safeParse(req.body);
  if (!parsed.success) {
    logger.warn({ errors: parsed.error.errors }, "Invalid bot create payload");
    return res.status(400).json({ error: "Invalid bot configuration" });
  }

  const input = parsed.data;
  if (input.platform === "telegram" && input.botMode !== "ai") {
    return res.status(400).json({ error: "Commands-only and All in one modes are currently available for Discord bots." });
  }
  if (input.botMode !== "commands" && !input.openRouterApiKey?.trim()) {
    return res.status(400).json({ error: "An OpenRouter API key is required for AI chatbot mode." });
  }
  const bot = await createBot(userId, {
    name: input.name,
    platform: input.platform,
    botMode: input.platform === "discord" ? input.botMode : "ai",
    discordToken: input.discordToken || null,
    discordClientId: input.discordClientId || null,
    telegramToken: input.telegramToken || null,
    openRouterApiKey: input.openRouterApiKey ?? "",
    openRouterModel: input.openRouterModel,
    systemPrompt: input.systemPrompt,
    commandPrefix: input.commandPrefix || null,
  });

  const response = CreateBotResponse.safeParse(bot);
  if (!response.success) {
    logger.error({ errors: response.error.errors }, "Invalid bot response shape");
    return res.status(500).json({ error: "Invalid bot response" });
  }

  return res.status(201).json(response.data);
});

router.get("/bots/:id/status", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  if (Number.isNaN(botId)) {
    return res.status(400).json({ error: "Invalid bot id" });
  }

  const bot = await getBotById(userId, botId);
  if (!bot) {
    return res.status(404).json({ error: "Bot not found" });
  }

  const parsed = GetBotStatusResponse.safeParse(bot);
  if (!parsed.success) {
    logger.error({ errors: parsed.error.errors }, "Invalid bot status shape");
    return res.status(500).json({ error: "Invalid bot status" });
  }

  return res.json(parsed.data);
});

router.post("/bots/:id/start", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  if (Number.isNaN(botId)) {
    return res.status(400).json({ error: "Invalid bot id" });
  }

  const result = await startBot(userId, botId);
  const bot = await getBotById(userId, botId);

  const parsed = StartBotResponse.safeParse({ ...bot, ...result });
  if (!parsed.success) {
    logger.error({ errors: parsed.error.errors }, "Invalid start bot response shape");
    return res.status(500).json({ error: "Invalid bot status" });
  }

  if (result.status === "error") {
    return res.status(500).json(parsed.data);
  }

  return res.json(parsed.data);
});

router.post("/bots/:id/stop", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  if (Number.isNaN(botId)) {
    return res.status(400).json({ error: "Invalid bot id" });
  }

  const result = await stopBot(userId, botId);
  const bot = await getBotById(userId, botId);

  const parsed = StopBotResponse.safeParse({ ...bot, ...result });
  if (!parsed.success) {
    logger.error({ errors: parsed.error.errors }, "Invalid stop bot response shape");
    return res.status(500).json({ error: "Invalid bot status" });
  }

  return res.json(parsed.data);
});

router.delete("/bots/:id", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  if (Number.isNaN(botId)) {
    return res.status(400).json({ error: "Invalid bot id" });
  }

  const deleted = await deleteBot(userId, botId);
  if (!deleted) {
    return res.status(404).json({ error: "Bot not found" });
  }

  return res.status(204).send();
});

router.patch("/bots/:id", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  if (Number.isNaN(botId)) {
    return res.status(400).json({ error: "Invalid bot id" });
  }

  const parsed = UpdateBotBody.safeParse(req.body);
  if (!parsed.success) {
    logger.warn({ errors: parsed.error.errors }, "Invalid bot update payload");
    return res.status(400).json({ error: "Invalid bot configuration" });
  }

  const input = parsed.data;
  const existingBot = await getBotById(userId, botId);
  if (!existingBot) {
    return res.status(404).json({ error: "Bot not found" });
  }
  const nextPlatform = input.platform ?? existingBot.platform;
  const nextMode = input.botMode ?? existingBot.botMode;
  const nextApiKey = input.openRouterApiKey ?? existingBot.openRouterApiKey;
  if (nextPlatform === "telegram" && nextMode !== "ai") {
    return res.status(400).json({ error: "Commands-only and All in one modes are currently available for Discord bots." });
  }
  if (nextMode !== "commands" && !nextApiKey?.trim()) {
    return res.status(400).json({ error: "An OpenRouter API key is required for AI chatbot mode." });
  }
  const bot = await updateBot(userId, botId, {
    name: input.name,
    platform: input.platform,
    botMode: input.platform === "telegram" ? "ai" : input.botMode,
    discordToken: input.discordToken ?? null,
    discordClientId: input.discordClientId ?? null,
    telegramToken: input.telegramToken ?? null,
    openRouterApiKey: input.openRouterApiKey,
    openRouterModel: input.openRouterModel,
    systemPrompt: input.systemPrompt,
    commandPrefix: input.commandPrefix ?? null,
  });

  if (!bot) {
    return res.status(404).json({ error: "Bot not found" });
  }

  const response = UpdateBotResponse.safeParse(bot);
  if (!response.success) {
    logger.error({ errors: response.error.errors }, "Invalid bot response shape");
    return res.status(500).json({ error: "Invalid bot response" });
  }

  return res.json(response.data);
});

router.get("/bots/:id/servers", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  if (Number.isNaN(botId)) {
    return res.status(400).json({ error: "Invalid bot id" });
  }

  const bot = await getBotById(userId, botId);
  if (!bot) return res.status(404).json({ error: "Bot not found" });

  try {
    const servers = await listDiscordServers(userId, botId);
    const response = ListDiscordServersResponse.safeParse({ servers });
    if (!response.success) {
      logger.error({ errors: response.error.errors }, "Invalid Discord server list shape");
      return res.status(500).json({ error: "Invalid Discord server list" });
    }
    return res.json(response.data);
  } catch (err) {
    return sendDiscordManagementError(res, err);
  }
});

router.get("/bots/:id/servers/:guildId/members", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  const guildId = req.params.guildId;
  if (Number.isNaN(botId) || !guildId) {
    return res.status(400).json({ error: "Invalid bot or server id" });
  }

  const bot = await getBotById(userId, botId);
  if (!bot) return res.status(404).json({ error: "Bot not found" });

  try {
    const members = await listDiscordServerMembers(userId, botId, guildId);
    const response = ListDiscordServerMembersResponse.safeParse({ members });
    if (!response.success) {
      logger.error({ errors: response.error.errors }, "Invalid Discord member list shape");
      return res.status(500).json({ error: "Invalid Discord member list" });
    }
    return res.json(response.data);
  } catch (err) {
    return sendDiscordManagementError(res, err);
  }
});

router.post("/bots/:id/servers/:guildId/messages", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  const guildId = req.params.guildId;
  if (Number.isNaN(botId) || !guildId) {
    return res.status(400).json({ error: "Invalid bot or server id" });
  }

  const parsed = SendDiscordServerMessageBody.safeParse(req.body);
  if (!parsed.success) {
    logger.warn({ errors: parsed.error.errors }, "Invalid Discord member message payload");
    return res.status(400).json({ error: "Select at least one member and provide a message up to 2000 characters." });
  }

  const bot = await getBotById(userId, botId);
  if (!bot) return res.status(404).json({ error: "Bot not found" });

  try {
    const result = await startDiscordServerMessageJob(userId, botId, guildId, parsed.data);
    const response = SendDiscordServerMessageResponse.safeParse(result);
    if (!response.success) {
      logger.error({ errors: response.error.errors }, "Invalid Discord message result shape");
      return res.status(500).json({ error: "Invalid Discord message result" });
    }
    return res.status(202).json(response.data);
  } catch (err) {
    return sendDiscordManagementError(res, err);
  }
});

router.get("/bots/:id/servers/:guildId/messages/jobs/:jobId", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const botId = Number(req.params.id);
  const guildId = req.params.guildId;
  const jobId = req.params.jobId;
  if (Number.isNaN(botId) || !guildId || !jobId) {
    return res.status(400).json({ error: "Invalid bot, server, or delivery job id" });
  }

  const bot = await getBotById(userId, botId);
  if (!bot) return res.status(404).json({ error: "Bot not found" });

  try {
    const result = getDiscordServerMessageJob(userId, botId, guildId, jobId);
    if (!result) {
      return res.status(404).json({ error: "Delivery job not found" });
    }
    const response = GetDiscordServerMessageJobResponse.safeParse(result);
    if (!response.success) {
      logger.error({ errors: response.error.errors }, "Invalid Discord message job shape");
      return res.status(500).json({ error: "Invalid Discord message job" });
    }
    return res.json(response.data);
  } catch (err) {
    return sendDiscordManagementError(res, err);
  }
});

export default router;
