"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BarChart3,
  Building2,
  Check,
  Heart,
  Home,
  Keyboard,
  Layers,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  Search,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { GeminiIcon } from "@/components/flats/gemini-badge";
import { CommandPalette } from "@/components/command-palette";
import { useToast } from "@/components/toast-provider";

const NAV_ITEMS = [
  { href: "/", label: "Пошук", icon: Building2 },
  { href: "/queue", label: "Черга AI", icon: Layers, showQueueBadges: true },
  { href: "/saved", label: "Збережені", icon: Heart },
  { href: "/streets", label: "Вулиці", icon: MapPin },
  { href: "/analysis", label: "Аналіз", icon: BarChart3 },
];

interface AuthMeResponse {
  authenticated: boolean;
  user: {
    email: string;
    name: string;
    provider: "google" | "telegram" | "dev";
  } | null;
}

interface SyncFeedback {
  type: "success" | "error";
  text: string;
}

function getInitials(name?: string, email?: string): string {
  const src = (name || email || "U").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

export const Navbar = React.memo(function Navbar() {
  const pathname = usePathname();
  const isLoginPage = pathname === "/login";
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [dark, setDark] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [syncFeedback, setSyncFeedback] = React.useState<SyncFeedback | null>(
    null
  );
  const syncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleFeedbackClear = React.useCallback((delayMs: number) => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = setTimeout(() => {
      setSyncFeedback(null);
      syncTimerRef.current = null;
    }, delayMs);
  }, []);

  React.useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

  React.useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("flats-theme");
    } catch {
      // ignore storage errors in restricted contexts
    }
    const isDark =
      saved === "dark" ||
      (saved !== "light" &&
        (document.documentElement.classList.contains("dark") ||
          window.matchMedia("(prefers-color-scheme: dark)").matches));
    document.documentElement.classList.toggle("dark", isDark);
    queueMicrotask(() => setDark(isDark));
  }, []);

  const toggleTheme = React.useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("flats-theme", next ? "dark" : "light");
      } catch {
        // ignore storage errors in restricted contexts
      }
      window.dispatchEvent(new CustomEvent("flats-theme-change", { detail: next }));
      return next;
    });
  }, []);

  const syncMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/sync/trigger", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Помилка оновлення");
      }
      return res.json() as Promise<{ ok: boolean; synced?: number }>;
    },
    onMutate: () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      setSyncFeedback(null);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
      queryClient.invalidateQueries({ queryKey: ["analysis"] });
      queryClient.invalidateQueries({ queryKey: ["streets"] });
      setSyncFeedback({
        type: "success",
        text: `Оновлено: ${res.synced ?? 0} кв.`,
      });
      toast({
        tone: "success",
        title: `Синхронізовано з LUN: ${res.synced ?? 0} кв.`,
      });
      scheduleFeedbackClear(4000);
    },
    onError: () => {
      setSyncFeedback({
        type: "error",
        text: "Помилка оновлення",
      });
      toast({
        tone: "error",
        title: "Не вдалося оновити оголошення з LUN",
        action: {
          label: "Повторити",
          onClick: () => syncMutation.mutate(),
        },
      });
      scheduleFeedbackClear(5500);
    },
  });

  const { data: queueData } = useQuery<{
    unreadCount?: number;
    aiPendingCount?: number;
  }>({
    queryKey: ["queue-count"],
    enabled: !isLoginPage,
    queryFn: async () => {
      const res = await fetch("/api/queue?countOnly=1");
      if (!res.ok) return { unreadCount: 0, aiPendingCount: 0 };
      return res.json();
    },
    refetchInterval: 20_000,
  });

  const { data: authData } = useQuery<AuthMeResponse>({
    queryKey: ["auth-me"],
    enabled: !isLoginPage,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await fetch("/api/auth/me");
      if (!res.ok) return { authenticated: false, user: null };
      return res.json();
    },
  });

  if (isLoginPage) {
    return null;
  }

  const unreadCount = queueData?.unreadCount ?? 0;
  const aiPendingCount = queueData?.aiPendingCount ?? 0;
  const user = authData?.authenticated ? authData.user : null;
  const initials = getInitials(user?.name, user?.email);

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-13 max-w-[1600px] items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-5">
          <Link
            href="/"
            aria-label="Lviv Flats — На головну"
            title="Lviv Flats"
            className="flex shrink-0 items-center gap-2 font-semibold tracking-tight text-foreground"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-foreground text-background shadow-xs">
              <Home className="h-3.5 w-3.5" />
            </span>
            <span className="hidden text-sm sm:inline">Lviv Flats</span>
          </Link>

          <nav
            aria-label="Основна навігація"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              const tooltipLabel =
                item.showQueueBadges && aiPendingCount > 0
                  ? `${item.label} · ${aiPendingCount} в черзі`
                  : item.label;

              return (
                <Tooltip key={item.href}>
                  <TooltipTrigger
                    render={
                      <Link
                        href={item.href}
                        title={tooltipLabel}
                        aria-label={tooltipLabel}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-[13px]",
                          active
                            ? "bg-accent font-semibold text-foreground"
                            : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                        )}
                      />
                    }
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">{item.label}</span>
                    {item.showQueueBadges && aiPendingCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-500/15 px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-indigo-600 dark:text-indigo-300">
                        <GeminiIcon className="h-2.5 w-2.5" />
                        {aiPendingCount}
                      </span>
                    )}
                    {item.showQueueBadges && unreadCount > 0 && (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500/15 px-1 text-[10px] font-semibold tabular-nums text-rose-600 dark:text-rose-300">
                        {unreadCount}
                      </span>
                    )}
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="md:hidden">
                    {tooltipLabel}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Швидкі команди (Ctrl+K)"
            aria-label="Швидкі команди (Ctrl+K)"
            className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-muted/45 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Швидкий перехід...</span>
            <kbd className="hidden rounded border border-border/80 bg-background/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline">
              Ctrl K
            </kbd>
          </button>

          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  aria-label="Гарячі клавіші (?)"
                  className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
                />
              }
            >
              <Keyboard className="h-4 w-4" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Гарячі клавіші (?)</TooltipContent>
          </Tooltip>

          {user ? (
            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label="Меню акаунту"
                    title="Меню акаунту"
                    className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border/80 bg-foreground text-[11px] font-semibold text-background transition-all hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <span>{initials}</span>
                {syncMutation.isPending && (
                  <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 animate-ping rounded-full bg-emerald-500" />
                )}
                {!syncMutation.isPending && syncFeedback?.type === "error" && (
                  <span
                    aria-label="Помилка синхронізації"
                    className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border border-background bg-destructive"
                  />
                )}
              </PopoverTrigger>

              <PopoverContent align="end" className="w-68 p-1.5">
                <div className="flex items-center gap-2.5 px-2.5 py-2">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold">
                        {user.name}
                      </span>
                      <Badge
                        variant="secondary"
                        className="h-4 px-1 text-[10px] uppercase"
                      >
                        {user.provider}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>

                <Separator className="my-1" />

                {aiPendingCount > 0 && (
                  <Link
                    href="/queue?tab=ai"
                    onClick={() => setMenuOpen(false)}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-muted"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <GeminiIcon className="h-4 w-4 shrink-0" />
                      <span className="truncate">Черга Gemini AI</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-indigo-600 dark:text-indigo-300">
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-500 opacity-75" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-indigo-500" />
                      </span>
                      {aiPendingCount} в черзі
                    </span>
                  </Link>
                )}

                <button
                  type="button"
                  disabled={syncMutation.isPending}
                  onClick={() => syncMutation.mutate()}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-muted disabled:opacity-60",
                    syncFeedback?.type === "error" &&
                      "text-destructive hover:bg-destructive/10"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {syncFeedback?.type === "error" ? (
                      <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                    ) : syncFeedback?.type === "success" ? (
                      <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <RefreshCw
                        className={cn(
                          "h-4 w-4 shrink-0 text-muted-foreground",
                          syncMutation.isPending && "animate-spin text-primary"
                        )}
                      />
                    )}
                    <span className="truncate">
                      {syncFeedback?.text ??
                        (syncMutation.isPending
                          ? "Синхронізація..."
                          : "Оновити з LUN")}
                    </span>
                  </span>
                  {syncFeedback?.type === "error" && (
                    <span className="shrink-0 text-[11px] font-medium underline underline-offset-2">
                      Повторити
                    </span>
                  )}
                </button>

                <label className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-muted">
                  <span className="flex items-center gap-2">
                    {dark ? (
                      <Moon className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <Sun className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span>Темна тема</span>
                  </span>
                  <Switch checked={dark} onCheckedChange={toggleTheme} />
                </label>

                <Separator className="my-1" />

                <a
                  href="/auth/logout"
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Вийти</span>
                </a>
              </PopoverContent>
            </Popover>
          ) : (
            <Link
              href="/login"
              className={buttonVariants({ variant: "outline", size: "xs" })}
            >
              <LogIn className="mr-1 h-3.5 w-3.5" />
              Увійти
            </Link>
          )}
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        shortcutsOpen={shortcutsOpen}
        onShortcutsOpenChange={setShortcutsOpen}
        dark={dark}
        onToggleTheme={toggleTheme}
        onTriggerSync={() => syncMutation.mutate()}
      />
    </header>
  );
});
