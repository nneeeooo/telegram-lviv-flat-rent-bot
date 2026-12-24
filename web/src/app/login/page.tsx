"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Building2, LogIn, Send } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const ERROR_MESSAGES: Record<string, string> = {
  access_denied:
    "Доступ заборонено: email не запрошено або Telegram акаунт не прив'язаний в nneeeooo-auth.",
  server_error: "Помилка авторизації на сервері auth.nneeeooo.pp.ua.",
  invalid_state: "Сесія входу застаріла або некоректна. Спробуйте ще раз.",
  oidc_not_configured:
    "OIDC клієнт не налаштований (відсутні AUTH_CLIENT_ID / AUTH_CLIENT_SECRET).",
  dev_disabled: "Dev-вхід вимкнено в цьому середовищі.",
};

interface AuthMeResponse {
  authenticated: boolean;
  oidcConfigured: boolean;
  devLoginAllowed: boolean;
}

function LoginContent() {
  const searchParams = useSearchParams();
  const errorCode = searchParams.get("error");
  const next = searchParams.get("next") ?? "/";
  const nextQuery = next && next !== "/" ? `?next=${encodeURIComponent(next)}` : "";

  const { data } = useQuery<AuthMeResponse>({
    queryKey: ["auth-me"],
    queryFn: async () => {
      const res = await fetch("/api/auth/me");
      return res.json();
    },
  });

  const oidcConfigured = data?.oidcConfigured ?? false;
  const devLoginAllowed = data?.devLoginAllowed ?? true;

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1 text-center">
          <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
            <Building2 className="h-5 w-5" />
          </div>
          <CardTitle className="text-xl">Lviv Flats</CardTitle>
          <CardDescription>
            Вхід через nneeeooo-auth SSO (invite-only)
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-3">
          {errorCode && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Не вдалося увійти</AlertTitle>
              <AlertDescription>
                {ERROR_MESSAGES[errorCode] ?? `Помилка входу: ${errorCode}`}
              </AlertDescription>
            </Alert>
          )}

          {oidcConfigured ? (
            <a
              href={`/auth/login${nextQuery}`}
              className={buttonVariants({ className: "w-full" })}
            >
              <LogIn className="mr-2 h-4 w-4" />
              Sign in with Google
            </a>
          ) : (
            <Button type="button" className="w-full" disabled>
              <LogIn className="mr-2 h-4 w-4" />
              Sign in with Google
            </Button>
          )}

          {oidcConfigured ? (
            <a
              href={`/auth/login?provider=telegram${
                next && next !== "/" ? `&next=${encodeURIComponent(next)}` : ""
              }`}
              className={buttonVariants({ variant: "outline", className: "w-full" })}
            >
              <Send className="mr-2 h-4 w-4" />
              Sign in with Telegram
            </a>
          ) : (
            <Button type="button" variant="outline" className="w-full" disabled>
              <Send className="mr-2 h-4 w-4" />
              Sign in with Telegram
            </Button>
          )}

          {!oidcConfigured && (
            <p className="text-center text-xs text-muted-foreground">
              OIDC ще не налаштований в `.env` (потрібні `AUTH_CLIENT_ID` і
              `AUTH_CLIENT_SECRET`).
            </p>
          )}

          {devLoginAllowed && (
            <a
              href={`/auth/login?provider=dev${
                next && next !== "/" ? `&next=${encodeURIComponent(next)}` : ""
              }`}
              className={buttonVariants({ variant: "secondary", className: "w-full" })}
            >
              Continue as Dev (localhost)
            </a>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center text-sm text-muted-foreground">
          Завантаження...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
