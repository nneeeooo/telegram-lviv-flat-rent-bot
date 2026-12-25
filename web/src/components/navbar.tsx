"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  BarChart3,
  Building2,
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
import { Avatar, AvatarBadge, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { GeminiIcon } from "@/components/flats/gemini-badge";
import { CommandPalette } from "@/components/command-palette";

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
  const { resolvedTheme, setTheme } = useTheme();
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);

  const dark = resolvedTheme === "dark";
  const toggleTheme = React.useCallback(() => {
    setTheme(dark ? "light" : "dark");
  }, [dark, setTheme]);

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
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
      queryClient.invalidateQueries({ queryKey: ["analysis"] });
      queryClient.invalidateQueries({ queryKey: ["streets"] });
      toast.success(`Синхронізовано з LUN: ${res.synced ?? 0} кв.`);
    },
    onError: () => {
      toast.error("Не вдалося оновити оголошення з LUN", {
        action: {
          label: "Повторити",
          onClick: () => syncMutation.mutate(),
        },
      });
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
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex h-13 max-w-[1600px] items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            href="/"
            aria-label="Lviv Flats — На головну"
            className="flex shrink-0 items-center gap-2 font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Home className="size-3.5" />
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
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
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
                        aria-label={tooltipLabel}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          buttonVariants({
                            variant: active ? "secondary" : "ghost",
                            size: "sm",
                          }),
                          "shrink-0 gap-1.5"
                        )}
                      />
                    }
                  >
                    <Icon className="size-3.5" />
                    <span className="hidden md:inline">{item.label}</span>
                    {item.showQueueBadges && aiPendingCount > 0 && (
                      <Badge variant="secondary" className="h-4 gap-0.5 px-1 text-[10px] tabular-nums">
                        <GeminiIcon className="size-2.5" />
                        {aiPendingCount}
                      </Badge>
                    )}
                    {item.showQueueBadges && unreadCount > 0 && (
                      <Badge variant="destructive" className="h-4 min-w-4 px-1 text-[10px] tabular-nums">
                        {unreadCount}
                      </Badge>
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPaletteOpen(true)}
            aria-label="Швидкі команди (Ctrl+K)"
            className="gap-2 text-muted-foreground"
          >
            <Search className="size-3.5" />
            <span className="hidden lg:inline">Швидкий перехід...</span>
            <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
          </Button>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setShortcutsOpen(true)}
                  aria-label="Гарячі клавіші (?)"
                  className="hidden sm:inline-flex"
                />
              }
            >
              <Keyboard className="size-4" />
            </TooltipTrigger>
            <TooltipContent side="bottom">Гарячі клавіші (?)</TooltipContent>
          </Tooltip>

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Меню акаунту"
                    className="rounded-full p-0"
                  />
                }
              >
                <Avatar size="default">
                  <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                  {syncMutation.isPending && (
                    <AvatarBadge className="bg-emerald-500" />
                  )}
                  {!syncMutation.isPending && syncMutation.isError && (
                    <AvatarBadge className="bg-destructive" />
                  )}
                </Avatar>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
                    <Avatar size="default">
                      <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {user.name}
                        </span>
                        <Badge variant="secondary" className="h-4 px-1 text-[10px] uppercase">
                          {user.provider}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.email}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                </DropdownMenuGroup>

                <DropdownMenuSeparator />

                <DropdownMenuGroup>
                  {aiPendingCount > 0 && (
                    <DropdownMenuItem render={<Link href="/queue?tab=ai" />}>
                      <GeminiIcon className="size-4" />
                      <span className="flex-1">Черга Gemini AI</span>
                      <Badge variant="secondary" className="tabular-nums">
                        {aiPendingCount}
                      </Badge>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuItem
                    disabled={syncMutation.isPending}
                    onClick={() => syncMutation.mutate()}
                  >
                    {syncMutation.isPending ? (
                      <Spinner />
                    ) : (
                      <RefreshCw className="size-4" />
                    )}
                    <span>
                      {syncMutation.isPending
                        ? "Синхронізація..."
                        : "Оновити з LUN"}
                    </span>
                  </DropdownMenuItem>

                  <DropdownMenuItem onClick={toggleTheme}>
                    {dark ? (
                      <Sun className="size-4" />
                    ) : (
                      <Moon className="size-4" />
                    )}
                    <span>{dark ? "Світла тема" : "Темна тема"}</span>
                  </DropdownMenuItem>
                </DropdownMenuGroup>

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  variant="destructive"
                  render={<a href="/auth/logout" />}
                >
                  <LogOut className="size-4" />
                  <span>Вийти</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Link
              href="/login"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <LogIn className="size-3.5" />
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
