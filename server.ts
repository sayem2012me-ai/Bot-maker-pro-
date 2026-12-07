import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, "artifacts/discord-bot-maker");
const distPublicDir = path.resolve(frontendDir, "dist/public");
const distHtmlPath = path.resolve(distPublicDir, "index.html");
const apiBundlePath = path.resolve(__dirname, "dist/server-api-entry.mjs");

// Sync Clerk publishable key between backend and frontend naming conventions
const resolvedClerkPubKey =
  process.env.VITE_CLERK_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
  process.env.CLERK_PUBLISHABLE_KEY ||
  "";
if (resolvedClerkPubKey) {
  process.env.CLERK_PUBLISHABLE_KEY = resolvedClerkPubKey;
  process.env.VITE_CLERK_PUBLISHABLE_KEY = resolvedClerkPubKey;
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = resolvedClerkPubKey;
}

const isRunningUnderTsx =
  process.execArgv.some((arg) => arg.includes("tsx")) ||
  process.env.npm_lifecycle_event === "dev";
const isProd =
  process.env.NODE_ENV === "production" ||
  (!isRunningUnderTsx && fs.existsSync(distHtmlPath) && fs.existsSync(apiBundlePath));

if (isProd && !process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

function injectRuntimeEnv(html: string): string {
  const runtimeEnv = {
    VITE_CLERK_PUBLISHABLE_KEY:
      process.env.VITE_CLERK_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
      process.env.CLERK_PUBLISHABLE_KEY ||
      "",
    VITE_CLERK_PROXY_URL: process.env.VITE_CLERK_PROXY_URL || "",
  };
  const serialized = JSON.stringify(runtimeEnv).replace(/</g, "\\u003c");
  const scriptTag = `<script>window.__RUNTIME_ENV__ = ${serialized};</script>`;
  if (html.includes("</head>")) {
    return html.replace("</head>", `  ${scriptTag}\n  </head>`);
  }
  return `${scriptTag}\n${html}`;
}

async function ensureDatabaseSchema(pool: { query: (sql: string) => Promise<unknown> }) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS bots (
      id serial PRIMARY KEY,
      clerk_user_id text NOT NULL,
      name text NOT NULL,
      platform text NOT NULL DEFAULT 'discord',
      bot_mode text NOT NULL DEFAULT 'ai',
      discord_token text,
      discord_client_id text,
      telegram_token text,
      open_router_api_key text NOT NULL,
      open_router_model text NOT NULL,
      system_prompt text NOT NULL,
      command_prefix text,
      max_history integer NOT NULL DEFAULT 1000,
      is_running boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS bots_user_name_idx ON bots (clerk_user_id, name);

    CREATE TABLE IF NOT EXISTS bot_guild_settings (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      bot_id integer NOT NULL,
      guild_id text NOT NULL,
      settings jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS bot_guild_settings_bot_guild_idx ON bot_guild_settings (bot_id, guild_id);

    CREATE TABLE IF NOT EXISTS corwin_user_state (
      id serial PRIMARY KEY,
      bot_id integer NOT NULL,
      guild_id text NOT NULL,
      user_id text NOT NULL,
      coins integer NOT NULL DEFAULT 100,
      xp integer NOT NULL DEFAULT 0,
      level integer NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS corwin_user_state_bot_guild_user_idx ON corwin_user_state (bot_id, guild_id, user_id);

    CREATE TABLE IF NOT EXISTS additional_command_state (
      id serial PRIMARY KEY,
      bot_id integer NOT NULL,
      guild_id text NOT NULL,
      category text NOT NULL,
      subcommand text NOT NULL,
      last_user_id text,
      last_input text,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS additional_command_state_bot_guild_category_subcommand_idx ON additional_command_state (bot_id, guild_id, category, subcommand);

    CREATE TABLE IF NOT EXISTS conversation_history (
      id serial PRIMARY KEY,
      bot_id integer NOT NULL,
      discord_user_id text NOT NULL,
      channel_id text NOT NULL,
      messages jsonb NOT NULL DEFAULT '[]'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS conversation_history_bot_user_channel_idx ON conversation_history (bot_id, discord_user_id, channel_id);

    CREATE TABLE IF NOT EXISTS user_commands (
      id serial PRIMARY KEY,
      bot_id integer NOT NULL,
      owner_discord_user_id text NOT NULL,
      trigger text NOT NULL,
      response text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS user_commands_bot_owner_trigger_idx ON user_commands (bot_id, owner_discord_user_id, trigger);

    CREATE TABLE IF NOT EXISTS user_facts (
      id serial PRIMARY KEY,
      bot_id integer NOT NULL,
      discord_user_id text NOT NULL,
      fact_key text NOT NULL,
      fact_value text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS user_facts_bot_user_key_idx ON user_facts (bot_id, discord_user_id, fact_key);

    CREATE TABLE IF NOT EXISTS bot_tickets (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      bot_id integer NOT NULL,
      guild_id text NOT NULL,
      channel_id text NOT NULL,
      panel_message_id text,
      creator_id text NOT NULL,
      creator_name text NOT NULL,
      category_id text NOT NULL,
      category_name text NOT NULL,
      welcome_message text NOT NULL DEFAULT 'Welcome to support.',
      status text NOT NULL DEFAULT 'open',
      created_at timestamptz NOT NULL DEFAULT now(),
      closed_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS bot_tickets_bot_channel_uidx ON bot_tickets (bot_id, channel_id);
    CREATE INDEX IF NOT EXISTS bot_tickets_bot_guild_id_idx ON bot_tickets (bot_id, guild_id, id);
    CREATE INDEX IF NOT EXISTS bot_tickets_bot_guild_owner_category_idx ON bot_tickets (bot_id, guild_id, creator_id, category_id, status);
  `);
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || "3000");

  let restoreRunningBots: (() => Promise<void>) | null = null;
  let dbPool: { query: (sql: string) => Promise<unknown> } | null = null;

  if (process.env.DATABASE_URL) {
    let apiApp: express.Express;
    if (isProd && fs.existsSync(apiBundlePath)) {
      const mod = await import(apiBundlePath);
      apiApp = mod.apiApp;
      restoreRunningBots = mod.restoreRunningBots;
      dbPool = mod.pool;
    } else {
      const appMod = await import("./artifacts/api-server/src/app");
      const botMod = await import("./artifacts/api-server/src/lib/botManager");
      const dbMod = await import("./lib/db/src/index");
      apiApp = appMod.default;
      restoreRunningBots = botMod.restoreRunningBots;
      dbPool = dbMod.pool;
    }

    app.use((req, res, next) => {
      if (req.path.startsWith("/api")) {
        return apiApp(req, res, next);
      }
      return next();
    });
  } else {
    app.get("/api/healthz", (_req, res) => {
      res.json({ status: "ok", databaseConfigured: false });
    });
    app.use("/api", (_req, res) => {
      res.status(503).json({
        error: "DATABASE_URL is not configured yet. Please add it in Settings.",
      });
    });
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      configFile: path.resolve(frontendDir, "vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "custom",
    });

    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.path.startsWith("/api")) {
        return next();
      }
      try {
        const rawHtml = fs.readFileSync(
          path.resolve(frontendDir, "index.html"),
          "utf-8",
        );
        const transformed = await vite.transformIndexHtml(
          req.originalUrl,
          rawHtml,
        );
        const finalHtml = injectRuntimeEnv(transformed);
        res.status(200).set({ "Content-Type": "text/html" }).end(finalHtml);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    app.use(express.static(distPublicDir, { index: false }));
    app.use((req, res, next) => {
      if (req.path.startsWith("/api")) {
        return next();
      }
      const rawHtml = fs.readFileSync(distHtmlPath, "utf-8");
      const finalHtml = injectRuntimeEnv(rawHtml);
      res.status(200).set({ "Content-Type": "text/html" }).end(finalHtml);
    });
  }

  app.listen(port, "0.0.0.0", async () => {
    console.log(`Server listening on http://0.0.0.0:${port} (${isProd ? "production" : "development"})`);
    if (dbPool) {
      try {
        await ensureDatabaseSchema(dbPool);
      } catch (schemaErr) {
        console.error("Failed to initialize database schema:", schemaErr);
      }
    }
    if (restoreRunningBots) {
      try {
        await restoreRunningBots();
      } catch (restoreErr) {
        console.error("Failed to restore running bots:", restoreErr);
      }
    }
  });
}

startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
