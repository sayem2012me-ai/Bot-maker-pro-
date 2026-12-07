import { Router, type Request, type Response } from "express";
import { getAuth } from "@clerk/express";
import { FetchModelsBody, FetchModelsResponse } from "@workspace/api-zod";
import { fetchOpenRouterModels } from "../lib/openrouter";
import { logger } from "../lib/logger";

const router = Router();

function requireUserId(req: Request, res: Response): string | null {
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return userId;
}

router.post("/models/fetch", async (req, res) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const parsed = FetchModelsBody.safeParse(req.body);

  if (!parsed.success) {
    logger.warn({ errors: parsed.error.errors }, "Invalid model fetch payload");
    return res.status(400).json({ error: "OpenRouter API key is required" });
  }

  try {
    const models = await fetchOpenRouterModels(parsed.data.openRouterApiKey);
    const response = FetchModelsResponse.safeParse({ models });

    if (!response.success) {
      logger.error(
        { errors: response.error.errors },
        "Invalid model list shape",
      );
      return res.status(500).json({ error: "Failed to parse model list" });
    }

    return res.json(response.data);
  } catch (err) {
    logger.error({ err }, "Failed to fetch OpenRouter models");
    const message = err instanceof Error ? err.message : "Model fetch failed";
    return res.status(500).json({ error: message });
  }
});

export default router;
