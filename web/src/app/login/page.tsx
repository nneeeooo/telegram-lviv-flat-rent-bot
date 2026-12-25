"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Home,
  Loader2,
  LogIn,
  Send,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

const ERROR_MESSAGES: Record<string, string> = {
  access_denied:
    "Доступ заборонено: email не запрошено або Telegram-акаунт не прив'язано в nneeeooo-auth.",
  server_error:
    "Помилка авторизації на сервері auth.nneeeooo.pp.ua. Спробуйте ще раз.",
  invalid_state:
    "Сесія входу застаріла або некоректна. Спробуйте увійти ще раз.",
  oidc_not_configured:
    "OIDC-клієнт не налаштований (відсутні AUTH_CLIENT_ID / AUTH_CLIENT_SECRET).",
  dev_disabled: "Вхід для розробника вимкнено в цьому середовищі.",
  unauthorized: "Потрібна авторизація для перегляду цієї сторінки.",
};

interface AuthMeResponse {
  authenticated: boolean;
  oidcConfigured: boolean;
  devLoginAllowed: boolean;
}

function LoginContent() {
  const searchParams = useSearchParams();
  const errorCode = searchParams.get("error");
  const rawNext = searchParams.get("next");
  const next =
    rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")
      ? rawNext
      : "/";
  const encodedNext = next && next !== "/" ? encodeURIComponent(next) : "";
  const nextQuery = encodedNext ? `?next=${encodedNext}` : "";
  const nextAmpQuery = encodedNext ? `&next=${encodedNext}` : "";

  const { data, isPending } = useQuery<AuthMeResponse>({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const res = await fetch("/api/auth/me");
      if (!res.ok) {
        return {
          authenticated: false,
          oidcConfigured: false,
          devLoginAllowed: false,
        };
      }
      return res.json();
    },
  });

  const oidcConfigured = data?.oidcConfigured ?? false;
  const devLoginAllowed = data?.devLoginAllowed ?? false;
  const isAuthenticated = data?.authenticated ?? false;

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-10">
      {/* Subtle ambient gradient mesh */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-32 left-1/2 h-[420px] w-[680px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,oklch(0.68_0.09_255/0.14),transparent_70%)] blur-2xl dark:bg-[radial-gradient(ellipse_at_center,oklch(0.55_0.12_260/0.18),transparent_70%)]" />
        <div className="absolute -bottom-36 left-1/4 h-[340px] w-[480px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,oklch(0.72_0.1_165/0.11),transparent_70%)] blur-2xl dark:bg-[radial-gradient(ellipse_at_center,oklch(0.55_0.1_165/0.12),transparent_70%)]" />
        <div className="absolute right-0 bottom-0 h-[300px] w-[420px] rounded-full bg-[radial-gradient(ellipse_at_center,oklch(0.7_0.04_260/0.12),transparent_70%)] blur-2xl dark:bg-[radial-gradient(ellipse_at_center,oklch(0.42_0.05_260/0.14),transparent_70%)]" />
      </div>

      <Card className="w-full max-w-[400px] border-border/70 bg-card/90 shadow-lg shadow-foreground/[0.03] backdrop-blur-md dark:shadow-black/35">
        <CardHeader className="space-y-3 pb-2 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-foreground text-background shadow-sm">
            <Home className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-xl font-semibold tracking-tight">
              Lviv Flats
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Пошук оренди квартир у Львові з картою та оцінкою Gemini AI
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 pt-2">
          {errorCode && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Не вдалося увійти</AlertTitle>
              <AlertDescription>
                {ERROR_MESSAGES[errorCode] ??
                  `Помилка входу (${errorCode}). Спробуйте ще раз.`}
              </AlertDescription>
            </Alert>
          )}

          {isAuthenticated && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/45 px-3 py-2 text-xs text-muted-foreground">
              <span>Ви вже увійшли в систему</span>
              <Link
                href={next}
                className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
              >
                <span>Відкрити</span>
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          )}

          <div className="space-y-2.5">
            {oidcConfigured ? (
              <a
                href={`/auth/login${nextQuery}`}
                className={buttonVariants({
                  size: "lg",
                  className: "h-10 w-full justify-between px-4 font-medium",
                })}
              >
                <span className="inline-flex items-center gap-2.5">
                  <LogIn className="h-4 w-4" />
                  <span>Увійти через Google</span>
                </span>
                <ArrowRight className="h-4 w-4 opacity-70" />
              </a>
            ) : (
              <Button
                type="button"
                size="lg"
                className="h-10 w-full justify-between px-4 font-medium"
                disabled
              >
                <span className="inline-flex items-center gap-2.5">
                  {isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogIn className="h-4 w-4" />
                  )}
                  <span>Увійти через Google</span>
                </span>
                <ArrowRight className="h-4 w-4 opacity-40" />
              </Button>
            )}

            {oidcConfigured ? (
              <a
                href={`/auth/login?provider=telegram${nextAmpQuery}`}
                className={buttonVariants({
                  variant: "outline",
                  size: "lg",
                  className: "h-10 w-full justify-between px-4 font-medium",
                })}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Send className="h-4 w-4" />
                  <span>Увійти через Telegram</span>
                </span>
                <ArrowRight className="h-4 w-4 opacity-60" />
              </a>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-10 w-full justify-between px-4 font-medium"
                disabled
              >
                <span className="inline-flex items-center gap-2.5">
                  <Send className="h-4 w-4" />
                  <span>Увійти через Telegram</span>
                </span>
                <ArrowRight className="h-4 w-4 opacity-40" />
              </Button>
            )}
          </div>

          {!isPending && !oidcConfigured && (
            <p className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-center text-xs text-muted-foreground">
              OIDC ще не налаштований у <code className="font-mono">.env</code>{" "}
              (потрібні <code className="font-mono">AUTH_CLIENT_ID</code> та{" "}
              <code className="font-mono">AUTH_CLIENT_SECRET</code>).
            </p>
          )}

          {devLoginAllowed && (
            <div className="space-y-3 pt-1">
              <div className="relative flex items-center gap-2">
                <Separator className="flex-1" />
                <span className="text-[11px] font-medium text-muted-foreground">
                  Локальний режим
                </span>
                <Separator className="flex-1" />
              </div>

              <a
                href={`/auth/login?provider=dev${nextAmpQuery}`}
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "h-10 w-full gap-2 font-medium",
                })}
              >
                <Terminal className="h-4 w-4" />
                <span>Увійти як розробник (localhost)</span>
              </a>
            </div>
          )}
        </CardContent>

        <CardFooter className="justify-center border-t border-border/60 bg-muted/30 py-3">
          <p className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Закритий доступ за запрошенням · nneeeooo-auth SSO</span>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Завантаження...</span>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
