"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Building2,
  Heart,
  Inbox,
  LogIn,
  LogOut,
  MapPin,
  Moon,
  RefreshCw,
  Sun,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";

const NAV_ITEMS = [
  { href: "/", label: "Explore", icon: Building2 },
  { href: "/queue", label: "Queue", icon: Inbox, showUnread: true },
  { href: "/saved", label: "Saved", icon: Heart },
  { href: "/streets", label: "Streets", icon: MapPin },
  { href: "/analysis", label: "Analysis", icon: BarChart3 },
];

interface AuthMeResponse {
  authenticated: boolean;
  user: {
    email: string;
    name: string;
    provider: "google" | "telegram" | "dev";
  } | null;
}

export function Navbar() {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [dark, setDark] = React.useState(false);
  const [syncBadge, setSyncBadge] = React.useState<string | null>(null);

  React.useEffect(() => {
    const saved = localStorage.getItem("flats-theme");
    const isDark =
      saved === "dark" ||
      (!saved && document.documentElement.classList.contains("dark"));
    document.documentElement.classList.toggle("dark", isDark);
    queueMicrotask(() => setDark(isDark));
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("flats-theme", next ? "dark" : "light");
    window.dispatchEvent(new CustomEvent("flats-theme-change", { detail: next }));
  };

  const syncMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/sync/trigger", { method: "POST" });
      if (!res.ok) throw new Error("Sync failed");
      return res.json() as Promise<{ ok: boolean; synced?: number }>;
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
      queryClient.invalidateQueries({ queryKey: ["analysis"] });
      queryClient.invalidateQueries({ queryKey: ["streets"] });
      setSyncBadge(`${res.synced ?? 0} кв.`);
      setTimeout(() => setSyncBadge(null), 3000);
    },
  });

  const { data: queueData } = useQuery<{ unreadCount?: number }>({
    queryKey: ["queue-count"],
    queryFn: async () => {
      const res = await fetch("/api/queue?countOnly=1");
      if (!res.ok) return { unreadCount: 0 };
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const { data: authData } = useQuery<AuthMeResponse>({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const res = await fetch("/api/auth/me");
      if (!res.ok) return { authenticated: false, user: null };
      return res.json();
    },
  });

  const unreadCount = queueData?.unreadCount ?? 0;

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between px-4">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
              L
            </span>
            <span className="hidden sm:inline">Lviv Flats</span>
            <span className="hidden text-xs font-normal text-muted-foreground md:inline">
              Франківський
            </span>
          </Link>

          <nav className="flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden md:inline">{item.label}</span>
                  {item.showUnread && unreadCount > 0 && (
                    <Badge
                      variant={active ? "secondary" : "destructive"}
                      className="ml-0.5 h-5 min-w-5 px-1.5 text-[11px]"
                    >
                      {unreadCount}
                    </Badge>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending}
            title="Синхронізувати з LUN"
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", syncMutation.isPending && "animate-spin")}
            />
            <span className="hidden sm:inline">
              {syncBadge ?? (syncMutation.isPending ? "Оновлення..." : "Оновити")}
            </span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={toggleTheme}
            title={dark ? "Світла тема" : "Темна тема"}
            aria-label="Перемкнути тему"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          {authData?.authenticated && authData.user ? (
            <div className="flex items-center gap-1.5">
              <span className="hidden text-xs text-muted-foreground lg:inline">
                {authData.user.name}
              </span>
              <a
                href="/auth/logout"
                title="Sign out"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                <LogOut className="h-4 w-4" />
                <span className="sr-only sm:not-sr-only sm:ml-1.5">Вийти</span>
              </a>
            </div>
          ) : (
            <Link
              href="/login"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <LogIn className="mr-1.5 h-4 w-4" />
              Увійти
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
