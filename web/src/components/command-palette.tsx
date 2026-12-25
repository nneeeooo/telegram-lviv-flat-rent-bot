"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Building2,
  Compass,
  Heart,
  Inbox,
  Keyboard,
  Layers,
  MapPin,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
} from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { LVIV_DISTRICTS } from "@/types/flat";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcutsOpen: boolean;
  onShortcutsOpenChange: (open: boolean) => void;
  dark: boolean;
  onToggleTheme: () => void;
  onTriggerSync: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

const SMART_PRESETS = [
  {
    label: "Власники до 20 000 ₴",
    href: "/?seller=owner&maxPrice=20000&hideScam=true",
    icon: User,
  },
  {
    label: "У зоні пошуку (Франківський)",
    href: "/?onlyInZone=true",
    icon: Compass,
  },
  {
    label: "Топ оцінка 4+ без шахраїв",
    href: "/?minScore=4&hideScam=true",
    icon: Sparkles,
  },
  {
    label: "1-кімнатні до $500",
    href: "/?rooms=1&currency=USD&maxPrice=500",
    icon: Building2,
  },
  {
    label: "З ванною та 2-спальним ліжком",
    href: "/?onlyBathtub=true&onlyDoubleBed=true",
    icon: SlidersHorizontal,
  },
];

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string[]; label: string }>;
}> = [
  {
    title: "Глобальні",
    items: [
      { keys: ["Ctrl", "K"], label: "Швидкі команди та перехід" },
      { keys: ["?"], label: "Показати гарячі клавіші" },
      { keys: ["/"], label: "Фокус у пошуку квартир" },
    ],
  },
  {
    title: "Перегляд квартири",
    items: [
      { keys: ["J", "↓"], label: "Наступна квартира" },
      { keys: ["K", "↑"], label: "Попередня квартира" },
      { keys: ["S"], label: "Зберегти / прибрати" },
      { keys: ["H"], label: "Приховати / повернути" },
      { keys: ["F"], label: "Фото на весь екран" },
      { keys: ["←", "→"], label: "Гортати фото" },
      { keys: ["Ctrl", "Enter"], label: "Зберегти особисту нотатку" },
    ],
  },
  {
    title: "Черга та вулиці",
    items: [
      { keys: ["A"], label: "Додати квартиру в чергу Gemini AI" },
      { keys: ["Enter"], label: "Відкрити обрану квартиру" },
      { keys: ["Ctrl", "Z"], label: "Скасувати зміну вулиці" },
    ],
  },
];

export function CommandPalette({
  open,
  onOpenChange,
  shortcutsOpen,
  onShortcutsOpenChange,
  dark,
  onToggleTheme,
  onTriggerSync,
}: CommandPaletteProps) {
  const router = useRouter();

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        onShortcutsOpenChange(false);
        onOpenChange(!open);
        return;
      }

      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key === "?" &&
        !isTypingTarget(e.target)
      ) {
        e.preventDefault();
        onOpenChange(false);
        onShortcutsOpenChange(!shortcutsOpen);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, shortcutsOpen, onOpenChange, onShortcutsOpenChange]);

  const navigateTo = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <>
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        title="Швидкий перехід та команди"
        description="Пошук сторінок, районів, пресетів фільтрів та дій"
        className="sm:max-w-lg"
      >
        <Command>
          <CommandInput placeholder="Перейти до сторінки, району або фільтру..." />
          <CommandList>
            <CommandEmpty>Нічого не знайдено.</CommandEmpty>

            <CommandGroup heading="Сторінки">
              <CommandItem onSelect={() => navigateTo("/")}>
                <Building2 />
                <span>Пошук квартир</span>
                <CommandShortcut>/</CommandShortcut>
              </CommandItem>
              <CommandItem onSelect={() => navigateTo("/queue?tab=ai")}>
                <Layers />
                <span>Черга Gemini AI</span>
              </CommandItem>
              <CommandItem onSelect={() => navigateTo("/queue?tab=incoming")}>
                <Inbox />
                <span>Нові оголошення (тріаж)</span>
              </CommandItem>
              <CommandItem onSelect={() => navigateTo("/saved")}>
                <Heart />
                <span>Збережені та порівняння</span>
              </CommandItem>
              <CommandItem onSelect={() => navigateTo("/streets")}>
                <MapPin />
                <span>Редактор вулиць та зони</span>
              </CommandItem>
              <CommandItem onSelect={() => navigateTo("/analysis")}>
                <BarChart3 />
                <span>Аналітика та тренди ринку</span>
              </CommandItem>
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup heading="Швидкі підбірки">
              {SMART_PRESETS.map((preset) => {
                const Icon = preset.icon;
                return (
                  <CommandItem
                    key={preset.href}
                    onSelect={() => navigateTo(preset.href)}
                  >
                    <Icon />
                    <span>{preset.label}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup heading="Райони Львова">
              {LVIV_DISTRICTS.map((district) => (
                <CommandItem
                  key={district}
                  value={`район ${district}`}
                  onSelect={() =>
                    navigateTo(`/?districts=${encodeURIComponent(district)}`)
                  }
                >
                  <MapPin />
                  <span>{district} район</span>
                </CommandItem>
              ))}
            </CommandGroup>

            <CommandSeparator />

            <CommandGroup heading="Дії">
              <CommandItem
                onSelect={() => {
                  onOpenChange(false);
                  onTriggerSync();
                }}
              >
                <RefreshCw />
                <span>Оновити оголошення з LUN</span>
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  onToggleTheme();
                  onOpenChange(false);
                }}
              >
                {dark ? <Sun /> : <Moon />}
                <span>
                  {dark
                    ? "Перемкнути на світлу тему"
                    : "Перемкнути на темну тему"}
                </span>
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  onOpenChange(false);
                  onShortcutsOpenChange(true);
                }}
              >
                <Keyboard />
                <span>Показати гарячі клавіші</span>
                <CommandShortcut>?</CommandShortcut>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>

      <Dialog open={shortcutsOpen} onOpenChange={onShortcutsOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Keyboard className="size-4 text-muted-foreground" />
              Гарячі клавіші
            </DialogTitle>
            <DialogDescription>
              Швидка навігація без миші по всьому застосунку
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {SHORTCUT_GROUPS.map((group) => (
              <div key={group.title} className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">
                  {group.title}
                </div>
                <div className="divide-y rounded-lg border">
                  {group.items.map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <span>{item.label}</span>
                      <KbdGroup>
                        {item.keys.map((k) => (
                          <Kbd key={k}>{k}</Kbd>
                        ))}
                      </KbdGroup>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
