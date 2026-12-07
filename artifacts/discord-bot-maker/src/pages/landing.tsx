import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { useUser } from "@clerk/react";
import { Bot, Terminal, Zap, Shield, Globe, ChevronRight } from "lucide-react";

export default function Landing() {
  const { isSignedIn, isLoaded } = useUser();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      setLocation("/dashboard");
    }
  }, [isLoaded, isSignedIn, setLocation]);

  if (isLoaded && isSignedIn) return null;

  return (
    <div className="min-h-[100dvh] bg-white text-slate-900 font-sans selection:bg-blue-100 flex flex-col relative overflow-hidden">
      {/* Background Effects */}
      <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_50%_-20%,_rgba(59,130,246,0.12),_transparent_70%)] pointer-events-none" />
      <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_80%_20%,_rgba(249,115,22,0.10),_transparent_40%)] pointer-events-none" />

      {/* Header */}
      <header className="relative z-10 flex items-center justify-between px-6 py-6 max-w-7xl mx-auto w-full">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-md bg-blue-600 flex items-center justify-center shadow-md">
            <Terminal className="h-5 w-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900">Bot Console</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/sign-in">
            <Button variant="ghost" className="text-slate-600 hover:text-slate-900 hover:bg-slate-100">
              Sign In
            </Button>
          </Link>
          <Link href="/sign-up">
            <Button className="bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-lg shadow-blue-600/20 transition-all hover:shadow-blue-600/40">
              Deploy Now
            </Button>
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 py-20 lg:py-32 max-w-5xl mx-auto w-full text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-orange-600 text-sm font-medium mb-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-500 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-orange-500"></span>
          </span>
           Discord + Telegram bots, ready to run
        </div>

        <h1 className="text-5xl md:text-7xl font-bold tracking-tighter leading-[1.1] mb-6 animate-in fade-in slide-in-from-bottom-6 duration-1000 delay-150 fill-mode-both text-slate-900">
          Command your own <br />
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-orange-500">
             intelligent Discord or Telegram bot.
          </span>
        </h1>

        <p className="text-lg md:text-xl text-slate-600 max-w-2xl mx-auto mb-10 animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-300 fill-mode-both">
           Deploy multiple AI-powered bots in seconds. Choose Discord or Telegram, connect your AI provider, and bring advanced intelligence to every conversation.
        </p>

        <div className="flex flex-col sm:flex-row items-center gap-4 w-full justify-center animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-500 fill-mode-both">
          <Link href="/sign-up">
            <Button size="lg" className="w-full sm:w-auto h-12 px-8 text-base bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-lg shadow-blue-600/20 transition-all hover:shadow-blue-600/40 group gap-2">
              Start Ignition <ChevronRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </Button>
          </Link>
          <Link href="/sign-in">
            <Button size="lg" variant="outline" className="w-full sm:w-auto h-12 px-8 text-base border-slate-300 bg-white hover:bg-slate-50 text-slate-900">
              Access Console
            </Button>
          </Link>
        </div>

        {/* Dashboard Preview Fake UI */}
        <div className="mt-24 w-full max-w-4xl mx-auto rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-12 duration-1000 delay-700 fill-mode-both">
          <div className="h-12 border-b border-slate-100 flex items-center px-4 bg-slate-50 gap-2">
            <div className="flex gap-1.5">
              <div className="w-3 h-3 rounded-full bg-red-400/70" />
              <div className="w-3 h-3 rounded-full bg-amber-400/70" />
              <div className="w-3 h-3 rounded-full bg-emerald-500/70" />
            </div>
            <div className="mx-auto bg-white border border-slate-200 px-24 py-1 rounded-md text-xs text-slate-500 font-mono">bot-console.local</div>
          </div>
          <div className="p-6 grid md:grid-cols-3 gap-6 text-left opacity-90">
            <div className="col-span-2 space-y-4">
              <div className="h-4 w-1/3 bg-slate-100 rounded-md" />
              <div className="h-10 w-full bg-slate-50 border border-slate-200 rounded-md" />
              <div className="h-32 w-full bg-slate-50 border border-slate-200 rounded-md" />
            </div>
            <div className="space-y-4">
              <div className="h-24 w-full bg-slate-50 border border-slate-200 rounded-md" />
              <div className="h-32 w-full bg-slate-50 border border-slate-200 rounded-md" />
            </div>
          </div>
        </div>
      </main>

      {/* Features Section */}
      <section className="relative z-10 py-24 bg-slate-50 border-y border-slate-100">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid md:grid-cols-3 gap-12">
            <div className="space-y-4">
              <div className="h-12 w-12 rounded-lg bg-blue-50 flex items-center justify-center border border-blue-100 text-blue-600">
                <Zap className="h-6 w-6" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">Instant Deployment</h3>
              <p className="text-slate-600 leading-relaxed">
                 Skip the boilerplate. Create, launch, and manage Discord and Telegram bots from a single console. We handle the platform connection and API bridging.
              </p>
            </div>
            <div className="space-y-4">
              <div className="h-12 w-12 rounded-lg bg-orange-50 flex items-center justify-center border border-orange-100 text-orange-500">
                <Globe className="h-6 w-6" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">Any Model, Any Time</h3>
              <p className="text-slate-600 leading-relaxed">
                Powered by OpenRouter. Switch between GPT-4, Claude 3, Llama, and hundreds of other models per bot, instantly without changing your code.
              </p>
            </div>
            <div className="space-y-4">
              <div className="h-12 w-12 rounded-lg bg-blue-50 flex items-center justify-center border border-blue-100 text-blue-600">
                <Shield className="h-6 w-6" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">Secure by Design</h3>
              <p className="text-slate-600 leading-relaxed">
                Your API keys are stored securely and only used to instantiate your personal bot instances. We don't log your conversations.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-100 bg-white py-8 text-center text-sm text-slate-500">
        <p>© {new Date().getFullYear()} Bot Console. All rights reserved.</p>
      </footer>
    </div>
  );
}
