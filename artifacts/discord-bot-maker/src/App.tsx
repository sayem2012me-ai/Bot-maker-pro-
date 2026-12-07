import React, { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import Dashboard from '@/pages/dashboard';
import AudiencePage from '@/pages/audience';
import Landing from '@/pages/landing';
import { Route, Switch, Router as WouterRouter, useLocation, Redirect } from 'wouter';
import { Toaster } from 'sonner';
import { ClerkProvider, SignIn, SignUp, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';

const runtimeEnv = (
  window as unknown as { __RUNTIME_ENV__?: Record<string, string> }
).__RUNTIME_ENV__;

const rawClerkKey =
  runtimeEnv?.VITE_CLERK_PUBLISHABLE_KEY ||
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ||
  "";

const clerkPubKey = rawClerkKey
  ? publishableKeyFromHost(window.location.hostname, rawClerkKey)
  : "";
const clerkProxyUrl =
  runtimeEnv?.VITE_CLERK_PROXY_URL || import.meta.env.VITE_CLERK_PROXY_URL || undefined;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

const queryClient = new QueryClient();

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-white text-slate-900 p-6">
          <div className="max-w-lg w-full border border-red-200 rounded-xl p-6 shadow-sm space-y-3">
            <h1 className="text-lg font-bold text-red-700">Application Error</h1>
            <p className="text-sm text-slate-700">{this.state.error.message}</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function HomeRedirect() {
  const { isSignedIn, isLoaded } = useUser();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), 2000);
    return () => window.clearTimeout(timer);
  }, []);

  if (!isLoaded && !timedOut) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-slate-700">
        <div className="text-sm font-medium animate-pulse">Loading Bot Console...</div>
      </div>
    );
  }
  if (isLoaded && isSignedIn) return <Redirect to="/dashboard" />;
  return <Landing />;
}

function DashboardRoute() {
  const { isSignedIn, isLoaded } = useUser();
  if (!isLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-slate-700">
        <div className="text-sm font-medium animate-pulse">Loading Dashboard...</div>
      </div>
    );
  }
  if (!isSignedIn) return <Redirect to="/" />;
  return <Dashboard />;
}

function AudienceRoute() {
  const { isSignedIn, isLoaded } = useUser();
  if (!isLoaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-slate-700">
        <div className="text-sm font-medium animate-pulse">Loading Audience...</div>
      </div>
    );
  }
  if (!isSignedIn) return <Redirect to="/" />;
  return <AudiencePage />;
}

function SignInPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background relative overflow-hidden">
      <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_50%_0%,_hsl(var(--primary)/0.15),_transparent_50%)]"></div>
      <div className="absolute top-10 left-10 opacity-10 pointer-events-none">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className="w-[400px] h-[400px] text-primary">
          <path d="M12 8V4H8"/>
          <rect width="16" height="12" x="4" y="8" rx="2"/>
          <path d="M2 14h2"/>
          <path d="M20 14h2"/>
          <path d="M15 13v2"/>
          <path d="M9 13v2"/>
        </svg>
      </div>
      <div className="z-10 relative">
        <SignIn routing="path" path={`${basePath}/sign-in`} />
      </div>
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background relative overflow-hidden">
      <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_50%_0%,_hsl(var(--primary)/0.15),_transparent_50%)]"></div>
      <div className="z-10 relative">
        <SignUp routing="path" path={`${basePath}/sign-up`} />
      </div>
    </div>
  );
}

function App() {
  const [location, setLocation] = useLocation();

  // Respect system/user preference; landing page uses the light theme by default.
  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  if (!clerkPubKey) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-slate-900 p-6">
        <div className="max-w-lg w-full border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <h1 className="text-xl font-bold">Discord Bot Maker — Environment Setup Required</h1>
          <p className="text-sm text-slate-600">
            Add your environment variables in AI Studio Settings (Secrets) and restart/refresh:
          </p>
          <ul className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-slate-800">
            <li>DATABASE_URL</li>
            <li>CLERK_PUBLISHABLE_KEY</li>
            <li>VITE_CLERK_PUBLISHABLE_KEY</li>
            <li>CLERK_SECRET_KEY</li>
            <li>DEFAULT_DISCORD_TOKEN (optional)</li>
            <li>DEFAULT_DISCORD_CLIENT_ID (optional)</li>
          </ul>
        </div>
      </div>
    );
  }

  return (
    <AppErrorBoundary>
      <ClerkProvider
        publishableKey={clerkPubKey}
        proxyUrl={clerkProxyUrl}
        routerPush={(to) => setLocation(stripBase(to))}
        routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
        signInUrl={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
        appearance={{
          variables: {
            colorPrimary: "hsl(210, 100%, 55%)",
            colorBackground: "hsl(220, 10%, 4%)",
            colorInput: "hsl(220, 10%, 12%)",
            colorInputForeground: "hsl(0, 0%, 98%)",
            fontFamily: "inherit",
            colorForeground: "hsl(0, 0%, 98%)",
            colorMutedForeground: "hsl(0, 0%, 60%)",
            colorNeutral: "hsl(220, 10%, 20%)",
            colorDanger: "hsl(0, 84%, 60%)",
            borderRadius: "0.75rem",
          },
          elements: {
            cardBox: "bg-zinc-950 border border-zinc-800 shadow-2xl rounded-xl",
            card: "bg-transparent",
            footer: "hidden",
          }
        }}
      >
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <WouterRouter base={basePath}>
              <Switch>
                <Route path="/" component={HomeRedirect} />
                <Route path="/dashboard/audience" component={AudienceRoute} />
                <Route path="/dashboard" component={DashboardRoute} />
                <Route path="/sign-in/*?" component={SignInPage} />
                <Route path="/sign-up/*?" component={SignUpPage} />
                <Route component={NotFound} />
              </Switch>
            </WouterRouter>
            <Toaster theme="dark" position="bottom-right" className="font-sans" />
          </TooltipProvider>
        </QueryClientProvider>
      </ClerkProvider>
    </AppErrorBoundary>
  );
}

export default App;