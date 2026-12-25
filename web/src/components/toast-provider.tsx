"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastTone = "default" | "success" | "error";

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  durationMs?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
  href?: {
    label: string;
    to: string;
  };
}

interface ToastItem extends ToastInput {
  id: number;
}

interface ToastContextValue {
  toast: (input: ToastInput) => number;
  dismiss: (id: number) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    return {
      toast: () => 0,
      dismiss: () => {},
    };
  }
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const nextIdRef = React.useRef(1);
  const timersRef = React.useRef<Map<number, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  const dismiss = React.useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const scheduleDismiss = React.useCallback(
    (id: number, ms: number) => {
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, ms);
      timersRef.current.set(id, timer);
    },
    []
  );

  const toast = React.useCallback(
    (input: ToastInput): number => {
      const id = nextIdRef.current++;
      const duration = input.durationMs ?? (input.action ? 5500 : 3800);
      setItems((prev) => [...prev.slice(-2), { ...input, id }]);
      scheduleDismiss(id, duration);
      return id;
    },
    [scheduleDismiss]
  );

  React.useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = React.useMemo(
    () => ({ toast, dismiss }),
    [toast, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {items.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 sm:w-96"
        >
          {items.map((item) => {
            const tone = item.tone ?? "default";
            return (
              <div
                key={item.id}
                role={tone === "error" ? "alert" : "status"}
                onMouseEnter={() => {
                  const t = timersRef.current.get(item.id);
                  if (t) {
                    clearTimeout(t);
                    timersRef.current.delete(item.id);
                  }
                }}
                onMouseLeave={() =>
                  scheduleDismiss(
                    item.id,
                    item.action ? 3000 : 2000
                  )
                }
                className={cn(
                  "pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-popover/98 px-3.5 py-3 text-sm text-popover-foreground shadow-lg backdrop-blur-md transition-all animate-in fade-in-0 slide-in-from-bottom-2 duration-150",
                  tone === "error"
                    ? "border-destructive/45"
                    : tone === "success"
                      ? "border-emerald-500/35"
                      : "border-border/80"
                )}
              >
                {tone === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : tone === "error" ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                )}

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-[13px] leading-snug font-medium text-foreground">
                    {item.title}
                  </div>
                  {item.description && (
                    <div className="text-xs leading-snug text-muted-foreground">
                      {item.description}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {item.action && (
                    <button
                      type="button"
                      onClick={() => {
                        item.action?.onClick();
                        dismiss(item.id);
                      }}
                      className="cursor-pointer rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background transition-opacity hover:opacity-90"
                    >
                      {item.action.label}
                    </button>
                  )}
                  {item.href && (
                    <Link
                      href={item.href.to}
                      onClick={() => dismiss(item.id)}
                      className="inline-flex items-center gap-0.5 rounded-md border border-border/80 bg-muted/60 px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                    >
                      <span>{item.href.label}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  )}
                  <button
                    type="button"
                    aria-label="Закрити сповіщення"
                    onClick={() => dismiss(item.id)}
                    className="cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}
