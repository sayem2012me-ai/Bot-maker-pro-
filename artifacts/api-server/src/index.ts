import app from "./app";
import { logger } from "./lib/logger";
import { restoreRunningBots } from "./lib/botManager";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Restore any bots that were running before the last shutdown. This keeps
  // bots online across deployments and server restarts when the host is up.
  try {
    await restoreRunningBots();
  } catch (restoreErr) {
    logger.error({ restoreErr }, "Failed to restore running bots");
  }
});
