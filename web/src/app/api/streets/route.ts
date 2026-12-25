import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getStreetStats,
  resetStreetOverrides,
  upsertStreetOverride,
} from "@/lib/store";
import { shortStreetName } from "@/lib/streets";

const MAX_STREET_NAME_LENGTH = 120;
const MIN_CUSTOM_STREET_LENGTH = 2;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const BARE_STREET_PREFIX_RE =
  /^(вулиця|вул\.?|площа|пл\.?|проспект|просп\.?|провулок|пров\.?)$/i;

function normalizeStreetWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

const tierSchema = z.enum(["listed", "adjacent", "excluded"], {
  error: "Некоректний статус вулиці",
});

const patchSchema = z.object({
  shortName: z
    .string({ error: "Назва вулиці є обов'язковою" })
    .refine(
      (s) => !CONTROL_CHAR_RE.test(s),
      "Назва вулиці містить неприпустимі символи"
    )
    .transform(normalizeStreetWhitespace)
    .pipe(
      z
        .string()
        .min(1, "Назва вулиці не може бути порожньою")
        .max(
          MAX_STREET_NAME_LENGTH,
          `Назва вулиці занадто довга (максимум ${MAX_STREET_NAME_LENGTH} символів)`
        )
        .refine(
          (s) => shortStreetName(s).length >= 1,
          "Назва вулиці не може бути порожньою"
        )
    ),
  fullName: z
    .string({ error: "Повна назва має бути рядком" })
    .refine(
      (s) => !CONTROL_CHAR_RE.test(s),
      "Повна назва вулиці містить неприпустимі символи"
    )
    .transform(normalizeStreetWhitespace)
    .pipe(
      z
        .string()
        .max(
          MAX_STREET_NAME_LENGTH,
          `Повна назва занадто довга (максимум ${MAX_STREET_NAME_LENGTH} символів)`
        )
    )
    .transform((s) => (s.length > 0 ? s : undefined))
    .optional(),
  tier: tierSchema,
});

const postSchema = z.object({
  name: z
    .string({ error: "Введіть назву вулиці" })
    .refine(
      (s) => !CONTROL_CHAR_RE.test(s),
      "Назва вулиці містить неприпустимі символи"
    )
    .transform(normalizeStreetWhitespace)
    .pipe(
      z
        .string()
        .min(
          MIN_CUSTOM_STREET_LENGTH,
          `Назва вулиці має містити щонайменше ${MIN_CUSTOM_STREET_LENGTH} символи`
        )
        .max(
          MAX_STREET_NAME_LENGTH,
          `Назва вулиці занадто довга (максимум ${MAX_STREET_NAME_LENGTH} символів)`
        )
        .refine(
          (s) => !BARE_STREET_PREFIX_RE.test(s),
          "Введіть повну назву вулиці, а не лише тип (вулиця, площа тощо)"
        )
        .refine(
          (s) => shortStreetName(s).length >= MIN_CUSTOM_STREET_LENGTH,
          `Коротка назва вулиці має містити щонайменше ${MIN_CUSTOM_STREET_LENGTH} символи`
        )
    ),
  tier: tierSchema.default("listed"),
});

async function parseJsonObject(
  request: NextRequest
): Promise<
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: NextResponse }
> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Некоректний формат JSON" },
        { status: 400 }
      ),
    };
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Тіло запиту має бути JSON-об'єктом" },
        { status: 400 }
      ),
    };
  }

  return { ok: true, body: raw as Record<string, unknown> };
}

export async function GET() {
  try {
    const data = await getStreetStats();
    return NextResponse.json(data);
  } catch (error) {
    console.error("[api/streets] GET failed:", error);
    return NextResponse.json(
      { error: "Не вдалося завантажити список вулиць" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const jsonResult = await parseJsonObject(request);
  if (!jsonResult.ok) return jsonResult.response;

  const parsed = patchSchema.safeParse(jsonResult.body);
  if (!parsed.success) {
    const firstIssue =
      parsed.error.issues[0]?.message ?? "Помилка валідації даних";
    return NextResponse.json(
      { error: firstIssue, details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const data = await upsertStreetOverride(parsed.data);
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("[api/streets] PATCH failed:", error);
    return NextResponse.json(
      { error: "Не вдалося оновити статус вулиці" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const jsonResult = await parseJsonObject(request);
  if (!jsonResult.ok) return jsonResult.response;

  const parsed = postSchema.safeParse(jsonResult.body);
  if (!parsed.success) {
    const firstIssue =
      parsed.error.issues[0]?.message ?? "Помилка валідації даних";
    return NextResponse.json(
      { error: firstIssue, details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const current = await getStreetStats();
    const candidateShort = shortStreetName(parsed.data.name).toLowerCase();
    const existing = current.streets.find(
      (s) => s.shortName.toLowerCase() === candidateShort
    );
    if (existing) {
      return NextResponse.json(
        { error: `Вулиця «${existing.shortName}» вже є у списку` },
        { status: 409 }
      );
    }

    const data = await upsertStreetOverride({
      shortName: parsed.data.name,
      fullName: parsed.data.name,
      tier: parsed.data.tier,
      isCustom: true,
    });
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("[api/streets] POST failed:", error);
    return NextResponse.json(
      { error: "Не вдалося додати вулицю" },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    const data = await resetStreetOverrides();
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("[api/streets] DELETE failed:", error);
    return NextResponse.json(
      { error: "Не вдалося скинути зміни вулиць" },
      { status: 500 }
    );
  }
}
