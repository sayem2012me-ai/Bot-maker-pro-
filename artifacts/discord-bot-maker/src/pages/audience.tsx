import { useClerk } from "@clerk/react";
import { Activity, ArrowLeft, LogOut, Terminal, Users } from "lucide-react";
import { Link } from "wouter";
import {
  getListBotsQueryKey,
  type Bot,
  useListBots,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { DiscordAudienceSection } from "@/pages/dashboard";

export default function AudiencePage() {
  const { signOut } = useClerk();
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const { data, isLoading } = useListBots({
    query: {
      queryKey: getListBotsQueryKey(),
      refetchInterval: 3000,
    },
  });

  const bots = (data?.bots ?? []) as Bot[];
  const discordBots = bots.filter((bot) => bot.platform === "discord");

  return (
    <div className="dashboard-shell min-h-screen text-slate-900 selection:bg-blue-100">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-[hsl(var(--background)/0.88)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 md:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-600 shadow-[0_8px_18px_hsl(var(--primary)/0.22)]">
              <Terminal className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight tracking-tight text-slate-900">Bot Console</h1>
              <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">Audience workspace</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-1.5 text-sm font-semibold text-slate-700 transition hover:bg-white">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Back to bots</span>
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2 border-slate-200 bg-white/80 text-slate-900 hover:bg-white"
              onClick={() => signOut({ redirectUrl: basePath || "/" })}
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 md:px-6 md:py-10">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-700">
              <Users className="h-4 w-4" />
              Discord tools
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-slate-900">Audience workspace</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Write an announcement on this website, choose the members who should receive it, and send it privately through your running Discord bot.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white/80 px-3 py-2 text-xs font-medium text-slate-600 shadow-sm">
            <Activity className="h-4 w-4 text-blue-600" />
            {discordBots.length} Discord bot{discordBots.length === 1 ? "" : "s"} available
          </div>
        </div>

        {isLoading ? (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.18fr)_minmax(320px,0.82fr)]">
            <div className="h-[520px] animate-pulse rounded-[1.75rem] bg-slate-200/70" />
            <div className="h-[420px] animate-pulse rounded-[1.75rem] bg-slate-200/70" />
          </div>
        ) : (
          <DiscordAudienceSection discordBots={discordBots} />
        )}
      </main>
    </div>
  );
}