import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useClerk, useUser } from "@clerk/react";
import {
  useListBots,
  useCreateBot,
  useUpdateBot,
  useStartBot,
  useStopBot,
  useDeleteBot,
  useListDiscordServers,
  useListDiscordServerMembers,
  useSendDiscordServerMessage,
  useGetDiscordServerMessageJob,
  getListBotsQueryKey,
  getListDiscordServersQueryKey,
  getListDiscordServerMembersQueryKey,
  getGetDiscordServerMessageJobQueryKey,
  type Bot,
  type BotCreateInput,
  type BotUpdateInput,
  type DiscordServerMessageResult,
  type DiscordServerMessageJob,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ModelPicker } from "@/components/model-picker";
import { Play, Square, ExternalLink, Activity, Bot as BotIcon, MessageSquare, Terminal, Loader2, LogOut, Plus, Pencil, Trash2, AlertTriangle, Server, Users, Send, Search, CheckSquare, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Link } from "wouter";

const DEFAULT_CLIENT_ID = "1499702800635007067";
const DISCORD_ADMIN_PERMISSIONS = "8";

const botFormSchema = z.object({
  name: z.string().min(1, "Bot name is required"),
  platform: z.enum(["discord", "telegram"]),
  botMode: z.enum(["ai", "commands", "all"]),
  discordToken: z.string().optional(),
  discordClientId: z.string().optional(),
  telegramToken: z.string().optional(),
  openRouterApiKey: z.string(),
  openRouterModel: z.string().min(1, "Model selection is required"),
  systemPrompt: z.string().min(1, "System prompt is required"),
  commandPrefix: z.string().optional(),
}).superRefine((values, context) => {
  if (values.botMode !== "commands" && !values.openRouterApiKey.trim()) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["openRouterApiKey"],
      message: "OpenRouter API Key is required for AI chatbot mode",
    });
  }
});

type BotFormValues = z.infer<typeof botFormSchema>;

function formatUptime(seconds?: number | null) {
  if (!seconds) return "0s";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

const StatusDot = ({ status }: { status: Bot["status"] | undefined }) => {
  const safeStatus = status || "idle";
  const colorMap: Record<string, string> = {
    online: "bg-emerald-500",
    connecting: "bg-amber-500",
    error: "bg-red-500",
    stopped: "bg-slate-400",
    idle: "bg-slate-400",
  };
  const isPulsing = safeStatus === "online" || safeStatus === "connecting";

  return (
    <div className="relative flex h-3 w-3">
      {isPulsing && (
        <span className={cn("animate-ping absolute inline-flex h-full w-full rounded-full opacity-75", colorMap[safeStatus])}></span>
      )}
      <span className={cn("relative inline-flex rounded-full h-3 w-3", colorMap[safeStatus])}></span>
    </div>
  );
};

function PlatformLogo({ platform, className = "h-5 w-5" }: { platform: Bot["platform"]; className?: string }) {
  if (platform === "telegram") {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path fill="currentColor" d="M21.6 4.2 18.4 19c-.24 1.04-.86 1.3-1.75.8l-4.84-3.57-2.34 2.25c-.26.26-.48.48-.98.48l.35-4.93 8.97-8.1c.39-.35-.09-.54-.61-.19L6.1 12.82 1.35 11.34c-1.03-.32-1.05-1.03.21-1.53L20.1 2.57c.86-.32 1.61.2 1.5 1.63Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="currentColor" d="M19.54 5.18A16.1 16.1 0 0 0 15.58 4l-.5 1.02a14.3 14.3 0 0 0-6.16 0L8.42 4a16.1 16.1 0 0 0-3.96 1.18C1.95 8.95 1.27 12.63 1.61 16.25a16 16 0 0 0 4.86 2.47l1.18-1.63c-.65-.24-1.27-.54-1.85-.9l.45-.35c3.57 1.67 7.44 1.67 10.97 0l.45.35c-.58.36-1.2.66-1.85.9l1.18 1.63a16 16 0 0 0 4.86-2.47c.4-4.2-.68-7.84-2.32-11.07ZM8.35 14.3c-1.06 0-1.93-.98-1.93-2.18s.85-2.18 1.93-2.18c1.08 0 1.95.98 1.93 2.18 0 1.2-.85 2.18-1.93 2.18Zm7.3 0c-1.06 0-1.93-.98-1.93-2.18s.85-2.18 1.93-2.18c1.08 0 1.95.98 1.93 2.18 0 1.2-.85 2.18-1.93 2.18Z" />
    </svg>
  );
}

function PlatformBadge({ platform }: { platform: Bot["platform"] }) {
  const isTelegram = platform === "telegram";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
        isTelegram
          ? "border-sky-200 bg-sky-50 text-sky-700"
          : "border-indigo-200 bg-indigo-50 text-indigo-700",
      )}
    >
      <PlatformLogo platform={platform} className="h-3.5 w-3.5" />
      {isTelegram ? "Telegram bot" : "Discord bot"}
    </span>
  );
}

function BotForm({
  initialValues,
  onSubmit,
  onCancel,
  isSubmitting,
  mode,
}: {
  initialValues: BotFormValues;
  onSubmit: (values: BotFormValues) => void;
  onCancel: () => void;
  isSubmitting: boolean;
  mode: "create" | "edit";
}) {
  const form = useForm<BotFormValues>({
    resolver: zodResolver(botFormSchema),
    defaultValues: initialValues,
  });

  useEffect(() => {
    form.reset(initialValues);
  }, [initialValues, form]);

  const effectiveClientId = (form.watch("discordClientId")?.trim() || DEFAULT_CLIENT_ID);
  const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${effectiveClientId}&scope=bot%20applications.commands&permissions=${DISCORD_ADMIN_PERMISSIONS}`;
  const platform = form.watch("platform");
  const botMode = form.watch("botMode");

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">Bot name</Label>
        <Input id="name" placeholder="My Helper Bot" {...form.register("name")} />
        {form.formState.errors.name && <p className="text-sm text-red-500">{form.formState.errors.name.message}</p>}
      </div>

      <div className="space-y-2">
        <Label>Choose a platform</Label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(["discord", "telegram"] as const).map((option) => {
            const selected = platform === option;
            const isTelegram = option === "telegram";
            return (
              <button
                key={option}
                type="button"
                onClick={() => {
                  form.setValue("platform", option, { shouldValidate: true });
                  if (option === "telegram") {
                    form.setValue("botMode", "ai", { shouldValidate: true });
                  }
                }}
                className={cn(
                  "flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition-all",
                  selected
                    ? isTelegram
                      ? "border-sky-500 bg-sky-50 shadow-sm"
                      : "border-indigo-500 bg-indigo-50 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300",
                )}
              >
                <span className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-lg",
                  isTelegram ? "bg-sky-500 text-white" : "bg-indigo-600 text-white",
                )}>
                  <PlatformLogo platform={option} className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-semibold text-slate-900">{isTelegram ? "Telegram" : "Discord"}</span>
                  <span className="block text-xs text-slate-500">{isTelegram ? "Run in Telegram chats" : "Run in servers and DMs"}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {platform === "discord" && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-900">Choose bot behavior</legend>
          <div role="radiogroup" aria-label="Bot behavior" className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {([
              ["ai", "AI chatbot", "Replies to conversations with AI and supports server commands."],
              ["commands", "Commands bot", "Runs commands only. It will not generate AI replies or need an AI key."],
              ["all", "All in one", "Combines AI replies with the full Discord slash-command toolkit."],
            ] as const).map(([value, title, description]) => {
              const selected = botMode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => form.setValue("botMode", value, { shouldValidate: true })}
                  className={cn(
                    "rounded-xl border-2 p-4 text-left transition-colors",
                    selected ? "border-blue-600 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300",
                  )}
                >
                  <span className="block font-semibold text-slate-900">{title}</span>
                  <span className="mt-1 block text-sm text-slate-600">{description}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {platform === "discord" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="discordToken">Discord bot token</Label>
            <Input id="discordToken" type="password" placeholder="Leave blank to use default" {...form.register("discordToken")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="discordClientId">Discord application ID</Label>
            <Input id="discordClientId" placeholder="Leave blank to use default" {...form.register("discordClientId")} />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="telegramToken">Telegram bot token</Label>
          <Input id="telegramToken" type="password" placeholder="Paste the token from @BotFather" {...form.register("telegramToken")} />
          <p className="text-xs text-slate-500">Create a bot with @BotFather, then paste its token here.</p>
        </div>
      )}

      {(platform === "telegram" || botMode !== "commands") ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="openRouterApiKey">OpenRouter API key</Label>
            <Input id="openRouterApiKey" type="password" placeholder="sk-or-..." {...form.register("openRouterApiKey")} />
            {form.formState.errors.openRouterApiKey && <p className="text-sm text-red-500">{form.formState.errors.openRouterApiKey.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="openRouterModel">Model</Label>
            <ModelPicker
              apiKey={form.watch("openRouterApiKey")}
              value={form.watch("openRouterModel")}
              onChange={(v) => form.setValue("openRouterModel", v)}
              disabled={!form.watch("openRouterApiKey")}
            />
            {form.formState.errors.openRouterModel && <p className="text-sm text-red-500">{form.formState.errors.openRouterModel.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="systemPrompt">System prompt</Label>
            <Textarea id="systemPrompt" rows={4} placeholder="You are a helpful and concise Discord bot..." {...form.register("systemPrompt")} />
            {form.formState.errors.systemPrompt && <p className="text-sm text-red-500">{form.formState.errors.systemPrompt.message}</p>}
          </div>
        </>
      ) : (
        <div className="rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          AI replies are disabled for this bot. It will respond only to its available Discord commands.
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="commandPrefix">Command prefix (optional)</Label>
        <Input id="commandPrefix" placeholder="!" {...form.register("commandPrefix")} />
      </div>

      <div className="flex items-center justify-between pt-2">
        {platform === "discord" ? (
          <a href={inviteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
            Invite to Discord <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <span className="text-sm text-slate-500">Telegram uses polling—no invite link needed.</span>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting} className="bg-blue-600 hover:bg-blue-700 text-white">
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {mode === "create" ? "Create Bot" : "Save Changes"}
          </Button>
        </div>
      </div>
    </form>
  );
}

const defaultBotValues: BotFormValues = {
  name: "",
  platform: "discord",
  botMode: "ai",
  discordToken: "",
  discordClientId: "",
  telegramToken: "",
  openRouterApiKey: "",
  openRouterModel: "openai/gpt-4o-mini",
  systemPrompt: "You are a helpful and concise Discord bot. Reply directly to the user's queries.",
  commandPrefix: "!",
};

export function DiscordAudienceSection({ discordBots }: { discordBots: Bot[] }) {
  const [selectedBotId, setSelectedBotId] = useState<number | undefined>(discordBots[0]?.id);
  const [selectedServerId, setSelectedServerId] = useState<string | undefined>();
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [message, setMessage] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [lastResult, setLastResult] = useState<DiscordServerMessageResult | null>(null);
  const [lastFailureSummary, setLastFailureSummary] = useState<DiscordServerMessageJob["failureSummary"]>([]);
  const [deliveryJobId, setDeliveryJobId] = useState<string>();
  const [deliveryProgress, setDeliveryProgress] = useState<DiscordServerMessageJob | null>(null);

  useEffect(() => {
    if (!discordBots.some((bot) => bot.id === selectedBotId)) {
      setSelectedBotId(discordBots[0]?.id);
      setSelectedServerId(undefined);
      setSelectedMemberIds([]);
      setLastResult(null);
    }
  }, [discordBots, selectedBotId]);

  useEffect(() => {
    setSelectedServerId(undefined);
    setSelectedMemberIds([]);
    setLastResult(null);
  }, [selectedBotId]);

  const selectedBot = discordBots.find((bot) => bot.id === selectedBotId);
  const canBrowse = selectedBot?.status === "online";
  const serverQuery = useListDiscordServers(selectedBotId ?? 0, {
    query: {
      queryKey: getListDiscordServersQueryKey(selectedBotId ?? 0),
      enabled: Boolean(selectedBotId && canBrowse),
      staleTime: 10_000,
    },
  });
  const servers = serverQuery.data?.servers ?? [];

  useEffect(() => {
    if (!servers.some((server) => server.id === selectedServerId)) {
      setSelectedServerId(servers[0]?.id);
      setSelectedMemberIds([]);
    }
  }, [servers, selectedServerId]);

  const memberQuery = useListDiscordServerMembers(selectedBotId ?? 0, selectedServerId ?? "", {
    query: {
      queryKey: getListDiscordServerMembersQueryKey(selectedBotId ?? 0, selectedServerId ?? ""),
      enabled: Boolean(selectedBotId && selectedServerId && canBrowse),
      staleTime: 10_000,
    },
  });
  const members = memberQuery.data?.members ?? [];
  const visibleMembers = members.filter((member) => {
    const search = memberSearch.trim().toLowerCase();
    if (!search) return true;
    return (
      member.displayName.toLowerCase().includes(search) ||
      member.username.toLowerCase().includes(search) ||
      member.id.includes(search)
    );
  });
  const selectableVisibleIds = visibleMembers.filter((member) => !member.isBot).map((member) => member.id);
  const selectableMemberIds = members.filter((member) => !member.isBot).map((member) => member.id);
  const allVisibleSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selectedMemberIds.includes(id));
  const allMembersSelected =
    selectableMemberIds.length > 0 && selectableMemberIds.every((id) => selectedMemberIds.includes(id));
  const sendMessage = useSendDiscordServerMessage();
  const deliveryJobQuery = useGetDiscordServerMessageJob(
    selectedBotId ?? 0,
    selectedServerId ?? "",
    deliveryJobId ?? "",
    {
      query: {
        queryKey: getGetDiscordServerMessageJobQueryKey(
          selectedBotId ?? 0,
          selectedServerId ?? "",
          deliveryJobId ?? "",
        ),
        enabled: Boolean(deliveryJobId && selectedBotId && selectedServerId),
        refetchInterval: deliveryJobId ? 1000 : false,
      },
    },
  );

  useEffect(() => {
    const progress = deliveryJobQuery.data;
    if (!progress || !deliveryJobId) return;

    setDeliveryProgress(progress);
    if (progress.status !== "completed" && progress.status !== "failed") return;

    if (progress.status === "completed") {
      const result: DiscordServerMessageResult = {
        requested: progress.requested,
        sent: progress.sent,
        failed: progress.failed,
        results: progress.results ?? [],
      };
      setLastResult(result);
      setLastFailureSummary(progress.failureSummary ?? []);
      setSelectedMemberIds([]);
      setMessage("");
      setAcknowledged(false);
      toast.success(`${progress.sent} message${progress.sent === 1 ? "" : "s"} sent`, {
        description: progress.failed
          ? `${progress.failed} recipient${progress.failed === 1 ? "" : "s"} could not receive it.`
          : "All selected recipients received the DM.",
      });
    } else {
      toast.error(progress.error || "Discord could not complete the announcement.");
    }

    setDeliveryJobId(undefined);
  }, [deliveryJobId, deliveryJobQuery.data]);

  const toggleMember = (memberId: string) => {
    setSelectedMemberIds((current) =>
      current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId],
    );
    setLastResult(null);
  };

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedMemberIds((current) => current.filter((id) => !selectableVisibleIds.includes(id)));
    } else {
      setSelectedMemberIds((current) => [
        ...current,
        ...selectableVisibleIds.filter((id) => !current.includes(id)),
      ]);
    }
    setLastResult(null);
  };

  const toggleAllMembers = () => {
    if (allMembersSelected) {
      setSelectedMemberIds([]);
    } else {
      setSelectedMemberIds(selectableMemberIds);
    }
    setLastResult(null);
  };

  const handleSend = () => {
    if (!selectedBotId || !selectedServerId || selectedMemberIds.length === 0 || !message.trim() || !acknowledged) {
      return;
    }

    setLastResult(null);
    setLastFailureSummary([]);
    sendMessage.mutate(
      {
        id: selectedBotId,
        guildId: selectedServerId,
        data: {
          memberIds: selectedMemberIds,
          content: message.trim(),
          acknowledged,
        },
      },
      {
        onSuccess: (result) => {
          setDeliveryJobId(result.jobId);
          setDeliveryProgress({
            jobId: result.jobId,
            requested: result.requested,
            processed: result.processed,
            sent: result.sent,
            failed: result.failed,
            remaining: result.remaining,
            percent: result.percent,
            status: result.status,
            results: [],
            error: null,
          });
        },
        onError: (err) => toast.error(err.message || "Could not send Discord messages"),
      },
    );
  };

  const selectedServer = servers.find((server) => server.id === selectedServerId);

  return (
    <section className="audience-workspace rounded-[1.75rem] p-1.5 text-slate-100 shadow-[0_24px_70px_hsl(222_38%_12%_/_0.18)]" id="discord-audience">
      <div className="relative z-[1] px-4 pb-5 pt-5 sm:px-7 sm:pb-7 sm:pt-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-200">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              Audience workspace
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">Reach the right people.</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">
              Write an announcement on this website, choose the human members who should receive it, and deliver it privately through your bot.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/10 px-3 py-2 text-xs text-slate-200">
            <Users className="h-4 w-4 text-blue-200" />
            <span>{discordBots.length} Discord bot{discordBots.length === 1 ? "" : "s"} available</span>
          </div>
        </div>
      </div>

      <div className="workspace-surface relative z-[1] rounded-[1.35rem] p-4 text-slate-900 sm:p-6">
        {discordBots.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-14 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
              <BotIcon className="h-6 w-6" />
            </div>
            <h3 className="font-semibold text-slate-900">Add a Discord bot to open this workspace</h3>
            <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">
              Your Discord bots will appear here once they have been configured. Start one to browse its servers and members.
            </p>
          </div>
        ) : (
          <>
            <div className="grid gap-4 border-b border-slate-200 pb-6 lg:grid-cols-[0.9fr_1.1fr]">
              <div className="space-y-2">
                <Label htmlFor="audience-bot" className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Bot connection</Label>
                <select
                  id="audience-bot"
                  value={selectedBotId ?? ""}
                  onChange={(event) => setSelectedBotId(Number(event.target.value) || undefined)}
                  disabled={Boolean(deliveryJobId)}
                  className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                  aria-describedby="audience-bot-help"
                >
                  {discordBots.map((bot) => (
                    <option key={bot.id} value={bot.id}>
                      {bot.name} — {bot.status}
                    </option>
                  ))}
                </select>
                <p id="audience-bot-help" className="flex items-center gap-1.5 text-xs text-slate-500">
                  <StatusDot status={selectedBot?.status} />
                  {selectedBot?.status === "online" ? "Connected and ready to browse" : "Bot must be online to browse"}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="audience-server" className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Server directory</Label>
                <select
                  id="audience-server"
                  value={selectedServerId ?? ""}
                  onChange={(event) => {
                    setSelectedServerId(event.target.value || undefined);
                    setSelectedMemberIds([]);
                    setLastResult(null);
                  }}
                  disabled={Boolean(deliveryJobId) || !canBrowse || serverQuery.isLoading || servers.length === 0}
                  className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">
                    {serverQuery.isLoading ? "Loading servers..." : servers.length ? "Choose a server" : "No servers available"}
                  </option>
                  {servers.map((server) => (
                    <option key={server.id} value={server.id}>
                      {server.name} — {server.memberCount.toLocaleString()} members
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500">
                  {selectedServer ? `${selectedServer.name} selected` : "Choose where to look for recipients"}
                </p>
              </div>
            </div>

            {!canBrowse && (
              <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-950" role="status">
                <Activity className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <p><span className="font-semibold">This bot is offline.</span> Start it above to load Discord servers and members.</p>
              </div>
            )}
            {canBrowse && serverQuery.isLoading && (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {[1, 2].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}
              </div>
            )}
            {canBrowse && serverQuery.isError && (
              <div className="mt-5 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3.5 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between" role="alert">
                <p><span className="font-semibold">Servers could not be loaded.</span> Check the bot connection and Server Members intent.</p>
                <Button variant="outline" size="sm" className="w-fit border-red-200 bg-red-50 text-red-800 hover:bg-red-100" onClick={() => void serverQuery.refetch()}>
                  <RefreshCw className="mr-2 h-3.5 w-3.5" /> Try again
                </Button>
              </div>
            )}
            {canBrowse && !serverQuery.isLoading && !serverQuery.isError && servers.length === 0 && (
              <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
                This bot is not currently in any Discord server.
              </div>
            )}

            {selectedServerId && canBrowse && (
              <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1.18fr)_minmax(320px,0.82fr)]">
                <Card className="overflow-hidden border-slate-200 bg-white shadow-sm">
                  <CardHeader className="border-b border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                            <Server className="h-4 w-4" />
                          </div>
                          <CardTitle className="text-base text-slate-900">Server members</CardTitle>
                        </div>
                        <CardDescription className="mt-2 text-xs">
                          {memberQuery.isLoading ? "Fetching the current member directory..." : `${members.length.toLocaleString()} members visible to this bot`}
                        </CardDescription>
                      </div>
                      <Button variant="outline" size="sm" className="w-fit gap-2 border-slate-300 bg-white" onClick={() => void memberQuery.refetch()} disabled={Boolean(deliveryJobId) || memberQuery.isFetching}>
                        <RefreshCw className={cn("h-3.5 w-3.5", memberQuery.isFetching && "animate-spin")} />
                        Refresh
                      </Button>
                    </div>
                    <div className="relative mt-4">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        value={memberSearch}
                        onChange={(event) => setMemberSearch(event.target.value)}
                        placeholder="Search name, username, or user ID"
                        aria-label="Search server members"
                        className="h-11 border-slate-300 bg-white pl-9"
                      />
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                       <span className="font-medium">{selectedMemberIds.length} recipient{selectedMemberIds.length === 1 ? "" : "s"} selected</span>
                       <div className="flex items-center gap-3">
                         <button type="button" className="font-semibold text-indigo-700 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50" onClick={toggleAllMembers} disabled={!selectableMemberIds.length || Boolean(deliveryJobId)}>
                           {allMembersSelected ? "Clear all" : "Select all members"}
                         </button>
                         {memberSearch.trim() && (
                           <button type="button" className="font-semibold text-blue-700 underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50" onClick={toggleAllVisible} disabled={!selectableVisibleIds.length || Boolean(deliveryJobId)}>
                             {allVisibleSelected ? "Clear filtered" : "Select filtered"}
                           </button>
                         )}
                       </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    {memberQuery.isLoading ? (
                      <div className="space-y-1 p-4">
                        {[1, 2, 3, 4, 5].map((item) => <div key={item} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}
                      </div>
                    ) : memberQuery.isError ? (
                      <div className="flex flex-col items-center px-6 py-12 text-center" role="alert">
                        <AlertTriangle className="h-6 w-6 text-red-500" />
                        <p className="mt-3 text-sm font-semibold text-slate-900">Members could not be loaded.</p>
                        <p className="mt-1 max-w-sm text-xs text-slate-500">
                          {memberQuery.error instanceof Error ? memberQuery.error.message : "Try refreshing this server directory."}
                        </p>
                        <Button variant="outline" size="sm" className="mt-4" onClick={() => void memberQuery.refetch()}>Try again</Button>
                      </div>
                    ) : visibleMembers.length === 0 ? (
                      <div className="px-6 py-12 text-center">
                        <Search className="mx-auto h-6 w-6 text-slate-300" />
                        <p className="mt-3 text-sm font-semibold text-slate-900">No members match your search.</p>
                        <p className="mt-1 text-xs text-slate-500">Try a display name, username, or full user ID.</p>
                      </div>
                    ) : (
                      <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
                        {visibleMembers.map((member) => {
                          const isSelected = selectedMemberIds.includes(member.id);
                          return (
                              <label key={member.id} className={cn("flex items-center gap-3 px-4 py-3 transition-colors sm:px-5", member.isBot ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-slate-50", isSelected && "bg-blue-50/80")}>
                            <input type="checkbox" checked={isSelected} disabled={member.isBot || Boolean(deliveryJobId)} onChange={() => toggleMember(member.id)} aria-label={`Select ${member.displayName}`} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                              {member.avatarUrl ? (
                                <img src={member.avatarUrl} alt="" className="h-9 w-9 rounded-full bg-slate-100 object-cover" />
                              ) : (
                                <div aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">{member.displayName.slice(0, 1).toUpperCase()}</div>
                              )}
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2 truncate text-sm font-semibold text-slate-900">{member.displayName}{member.isBot && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">BOT</span>}</span>
                                <span className="block truncate text-xs text-slate-500">@{member.username}</span>
                                <span className="block truncate font-mono text-[10px] text-slate-400">{member.id}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card className="h-fit overflow-hidden border-slate-200 bg-white shadow-sm">
                  <CardHeader className="border-b border-slate-200 bg-slate-50/70 p-4 sm:p-5">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                        <Send className="h-4 w-4" />
                      </div>
                         <CardTitle className="text-base text-slate-900">Send an announcement</CardTitle>
                    </div>
                    <CardDescription className="mt-2 text-xs leading-5">
                       Written here and delivered privately by <span className="font-semibold text-slate-700">{selectedBot?.name}</span> to each selected human member.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 p-4 sm:p-5">
                    <div className="space-y-2">
                       <Label htmlFor="discord-message" className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Announcement</Label>
                        <Textarea id="discord-message" value={message} onChange={(event) => setMessage(event.target.value.slice(0, 2000))} disabled={Boolean(deliveryJobId)} placeholder="Write the announcement your selected members expect to receive..." rows={7} maxLength={2000} className="resize-none border-slate-300 bg-slate-50 leading-6 focus:bg-white" />
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>{selectedMemberIds.length} recipient{selectedMemberIds.length === 1 ? "" : "s"} selected</span>
                        <span>{message.length}/2000</span>
                      </div>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-5 text-amber-950">
                      <div className="flex gap-2.5">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                        <p>Only message people who expect this communication. Discord rules and rate limits still apply.</p>
                      </div>
                    </div>
                    <label className="flex items-start gap-2.5 text-xs leading-5 text-slate-700">
                       <input type="checkbox" checked={acknowledged} disabled={Boolean(deliveryJobId)} onChange={(event) => setAcknowledged(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                       <span>I confirm these members expect this announcement and I will not use this tool for spam.</span>
                    </label>
                     {deliveryProgress && deliveryJobId && (
                       <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-sm text-blue-950" role="status" aria-live="polite">
                         <div className="flex items-center justify-between gap-3 font-semibold">
                           <span>{deliveryProgress.status === "queued" ? "Preparing delivery..." : "Sending Discord messages..."}</span>
                           <span>{deliveryProgress.percent}%</span>
                         </div>
                         <div className="mt-2 h-2 overflow-hidden rounded-full bg-blue-100">
                           <div className="h-full rounded-full bg-blue-600 transition-[width] duration-300" style={{ width: `${deliveryProgress.percent}%` }} />
                         </div>
                         <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-blue-800">
                           <span>{deliveryProgress.sent.toLocaleString()} sent</span>
                           <span>{deliveryProgress.remaining.toLocaleString()} remaining</span>
                           {deliveryProgress.failed > 0 && <span>{deliveryProgress.failed.toLocaleString()} failed</span>}
                         </div>
                       </div>
                     )}
                     <Button type="button" className="h-11 w-full gap-2 bg-blue-600 text-white shadow-sm hover:bg-blue-700" onClick={handleSend} disabled={sendMessage.isPending || Boolean(deliveryJobId) || !selectedMemberIds.length || !message.trim() || !acknowledged}>
                      {sendMessage.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                       {sendMessage.isPending ? "Starting delivery..." : deliveryJobId ? "Delivery in progress..." : `Send announcement to ${selectedMemberIds.length || 0} member${selectedMemberIds.length === 1 ? "" : "s"}`}
                    </Button>
                     {lastResult && (
                       <div className={cn(
                         "rounded-xl border p-3.5 text-sm",
                         lastResult.failed > 0
                           ? "border-amber-200 bg-amber-50 text-amber-950"
                           : "border-emerald-200 bg-emerald-50 text-emerald-950",
                       )} role="status">
                        <div className="flex items-center gap-2 font-semibold">
                           <CheckSquare className={cn("h-4 w-4", lastResult.failed > 0 ? "text-amber-700" : "text-emerald-700")} />
                           Last announcement: {lastResult.sent} sent, {lastResult.failed} failed
                        </div>
                         {lastResult.failed > 0 && (
                           <div className="mt-2 space-y-1 text-xs text-amber-900">
                             <p className="font-semibold">Why recipients failed:</p>
                             {lastFailureSummary?.slice(0, 3).map((failure) => (
                               <p key={failure.reason}>
                                 {failure.count.toLocaleString()} — {failure.reason}
                               </p>
                             ))}
                             {!lastFailureSummary?.length && (
                               <p>Discord did not return a detailed reason for these failures.</p>
                             )}
                           </div>
                         )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const queryClient = useQueryClient();
  const { signOut } = useClerk();
  const { user } = useUser();
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<Bot | null>(null);

  const { data: listData, isLoading: isListLoading } = useListBots({
    query: {
      queryKey: getListBotsQueryKey(),
      refetchInterval: 3000,
    },
  });

  const bots = listData?.bots ?? [];
  const createBot = useCreateBot();
  const updateBot = useUpdateBot();
  const startBot = useStartBot();
  const stopBot = useStopBot();
  const deleteBot = useDeleteBot();

  const runningCount = bots.filter((b) => b.status === "online" || b.status === "connecting").length;

  const handleCreate = (values: BotFormValues) => {
    const payload: BotCreateInput = {
      ...values,
      discordToken: values.discordToken ?? "",
      discordClientId: values.discordClientId ?? "",
      telegramToken: values.telegramToken ?? "",
    };
    createBot.mutate(
      { data: payload },
      {
        onSuccess: () => {
          toast.success("Bot created");
          setDialogOpen(false);
          queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
        },
        onError: (err) => toast.error(err.message || "Failed to create bot"),
      }
    );
  };

  const handleUpdate = (values: BotFormValues) => {
    if (!editingBot) return;
    const payload: BotUpdateInput = {
      ...values,
      discordToken: values.discordToken ?? "",
      discordClientId: values.discordClientId ?? "",
      telegramToken: values.telegramToken ?? "",
    };
    updateBot.mutate(
      { id: editingBot.id, data: payload },
      {
        onSuccess: () => {
          toast.success("Bot updated");
          setEditingBot(null);
          setDialogOpen(false);
          queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
        },
        onError: (err) => toast.error(err.message || "Failed to update bot"),
      }
    );
  };

  const handleStart = (bot: Bot) => {
    startBot.mutate(
      { id: bot.id },
      {
        onSuccess: (data) => {
          if (data.status === "error") {
            toast.error("Failed to start bot", { description: data.errorMessage || "Unknown error" });
          } else {
            toast.success("Bot starting", { description: `${bot.name} is connecting to Discord.` });
          }
          queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
        },
        onError: (err) => toast.error(err.message || "Failed to start bot"),
      }
    );
  };

  const handleStop = (bot: Bot) => {
    stopBot.mutate(
      { id: bot.id },
      {
        onSuccess: () => {
          toast.success("Bot stopped", { description: `${bot.name} disconnected.` });
          queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
        },
        onError: (err) => toast.error(err.message || "Failed to stop bot"),
      }
    );
  };

  const handleDelete = (bot: Bot) => {
    if (!confirm(`Delete "${bot.name}" permanently?`)) return;
    deleteBot.mutate(
      { id: bot.id },
      {
        onSuccess: () => {
          toast.success("Bot deleted");
          queryClient.invalidateQueries({ queryKey: getListBotsQueryKey() });
        },
        onError: (err) => toast.error(err.message || "Failed to delete bot"),
      }
    );
  };

  const openCreate = () => {
    setEditingBot(null);
    setDialogOpen(true);
  };

  const openEdit = (bot: Bot) => {
    setEditingBot(bot);
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingBot(null);
  };

  const dialogInitialValues: BotFormValues = editingBot
    ? {
        name: editingBot.name,
          platform: editingBot.platform,
        botMode: editingBot.botMode ?? "ai",
        discordToken: editingBot.discordToken ?? "",
        discordClientId: editingBot.discordClientId ?? "",
          telegramToken: editingBot.telegramToken ?? "",
        openRouterApiKey: editingBot.openRouterApiKey,
        openRouterModel: editingBot.openRouterModel,
        systemPrompt: editingBot.systemPrompt,
        commandPrefix: editingBot.commandPrefix ?? "",
      }
    : defaultBotValues;

  return (
    <div className="dashboard-shell min-h-screen text-slate-900 selection:bg-blue-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-[hsl(var(--background)/0.88)] backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 md:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-600 shadow-[0_8px_18px_hsl(var(--primary)/0.22)]">
              <Terminal className="h-5 w-5 text-white" />
            </div>
            <div>
               <h1 className="text-lg font-bold leading-tight tracking-tight text-slate-900">Bot Console</h1>
               <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Multi-Bot Control</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
             <Link href="/dashboard/audience" className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-100">
               <Users className="h-4 w-4" />
               <span className="hidden sm:inline">Audience</span>
             </Link>
             <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-1.5 text-sm sm:flex">
              <Activity className="h-4 w-4 text-blue-600" />
              <span className="font-medium">{runningCount} running</span>
              <span className="text-slate-400">/</span>
              <span className="text-slate-500">{bots.length} total</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
               className="gap-2 border-slate-200 bg-white/80 text-slate-900 hover:bg-white"
              onClick={() => signOut({ redirectUrl: basePath || "/" })}
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

       <main className="mx-auto max-w-7xl px-4 py-8 md:px-6 md:py-10">
         <div className="mb-7 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
             <h2 className="text-2xl font-bold tracking-tight text-slate-900">Your bots</h2>
             <p className="mt-1 text-sm text-slate-600">Create, configure, and run Discord and Telegram bots independently.</p>
          </div>
          <Button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white gap-2">
            <Plus className="h-4 w-4" /> Create Bot
          </Button>
        </div>

        {isListLoading ? (
           <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="h-48 animate-pulse bg-white border-slate-200" />
            ))}
          </div>
        ) : bots.length === 0 ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="py-16 flex flex-col items-center text-center">
              <div className="h-12 w-12 rounded-full bg-blue-50 flex items-center justify-center mb-4">
                <BotIcon className="h-6 w-6 text-blue-600" />
              </div>
              <h3 className="text-lg font-semibold text-slate-900">No bots yet</h3>
               <p className="text-slate-600 max-w-md mt-2 mb-6">Create your first Discord or Telegram bot and start chatting with AI.</p>
              <Button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white gap-2">
                <Plus className="h-4 w-4" /> Create Bot
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {bots.map((bot) => {
              const isRunning = bot.status === "online" || bot.status === "connecting";
              return (
                 <Card key={bot.id} className="border-slate-200/90 bg-white/90 shadow-[0_8px_24px_hsl(222_34%_18%_/_0.05)] transition-shadow hover:shadow-[0_14px_32px_hsl(222_34%_18%_/_0.1)]">
                  <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                         <div className={cn(
                           "h-10 w-10 rounded-full flex items-center justify-center border",
                           bot.platform === "telegram"
                             ? "bg-sky-50 border-sky-100 text-sky-600"
                             : "bg-indigo-50 border-indigo-100 text-indigo-600",
                         )}>
                           <PlatformLogo platform={bot.platform} className="h-5 w-5" />
                        </div>
                        <div>
                          <CardTitle className="text-lg text-slate-900">{bot.name}</CardTitle>
                          <CardDescription className="text-slate-500 flex items-center gap-2 mt-0.5">
                            <StatusDot status={bot.status} />
                            <span className="capitalize">{bot.status}</span>
                          </CardDescription>
                        </div>
                      </div>
                       <div className="flex flex-col items-end gap-2">
                         <PlatformBadge platform={bot.platform} />
                         <div className="flex gap-1">
                           <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-500 hover:text-blue-600" onClick={() => openEdit(bot)}>
                             <Pencil className="h-4 w-4" />
                           </Button>
                           <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-500 hover:text-red-600" onClick={() => handleDelete(bot)}>
                             <Trash2 className="h-4 w-4" />
                           </Button>
                         </div>
                       </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                     <div className="flex items-center justify-between text-slate-600">
                       <span>Bot type</span>
                        <span className="font-medium text-slate-900">
                          {bot.botMode === "commands" ? "Commands bot" : bot.botMode === "all" ? "All in one" : "AI chatbot"}
                        </span>
                     </div>
                     {bot.botMode !== "commands" && (
                       <div className="flex items-center justify-between text-slate-600">
                         <span className="flex items-center gap-1.5"><MessageSquare className="h-4 w-4" /> AI model</span>
                         <span className="font-medium text-slate-900 truncate max-w-[180px]">{bot.openRouterModel}</span>
                       </div>
                     )}
                    {bot.username && (
                      <div className="flex items-center justify-between text-slate-600">
                       <span>{bot.platform === "telegram" ? "Telegram bot" : "Discord user"}</span>
                        <span className="font-medium text-slate-900">{bot.username}</span>
                      </div>
                    )}
                     {bot.platform === "discord" && bot.guildCount != null && (
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Servers</span>
                        <span className="font-medium text-slate-900">{bot.guildCount}</span>
                      </div>
                    )}
                    {bot.uptimeSeconds != null && (
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Uptime</span>
                        <span className="font-medium text-slate-900">{formatUptime(bot.uptimeSeconds)}</span>
                      </div>
                    )}
                    {bot.errorMessage && (
                      <div className="flex items-start gap-2 rounded-md bg-red-50 p-2 text-xs text-red-700 border border-red-100">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{bot.errorMessage}</span>
                      </div>
                    )}
                  </CardContent>
                  <CardFooter className="pt-2">
                    <Button
                      variant={isRunning ? "outline" : "default"}
                      className={cn(
                        "w-full gap-2",
                        isRunning ? "border-slate-200 text-slate-900 hover:bg-slate-50" : "bg-blue-600 hover:bg-blue-700 text-white"
                      )}
                      onClick={() => (isRunning ? handleStop(bot) : handleStart(bot))}
                      disabled={startBot.isPending || stopBot.isPending}
                    >
                      {isRunning ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                      {isRunning ? "Stop Bot" : "Start Bot"}
                    </Button>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}

      </main>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-2xl bg-white border-slate-200 text-slate-900">
          <DialogHeader>
            <DialogTitle className="text-slate-900">{editingBot ? "Edit Bot" : "Create Bot"}</DialogTitle>
            <DialogDescription className="text-slate-600">
               {editingBot ? "Update your bot configuration." : "Choose Discord or Telegram, then connect your bot."}
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <BotForm
              mode={editingBot ? "edit" : "create"}
              initialValues={dialogInitialValues}
              onSubmit={editingBot ? handleUpdate : handleCreate}
              onCancel={closeDialog}
              isSubmitting={createBot.isPending || updateBot.isPending}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
