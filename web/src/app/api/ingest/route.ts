import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyBearerToken } from "@/lib/auth";
import { upsertListing } from "@/lib/store";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function sanitizeIngestPhotoUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (trimmed.startsWith("/api/photos/") && !trimmed.includes("..")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

const ingestSchema = z.object({
  id: z.string().trim().min(1),
  externalId: z.string().trim().min(1),
  source: z.enum(["olx", "lun", "domria", "viktor"]),
  sourceLabel: z.string().trim().min(1),
  url: z
    .string()
    .trim()
    .min(1)
    .refine((v) => {
      try {
        const parsed = new URL(v);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    }, "URL must use http or https"),
  title: z.string().trim().min(1),
  priceAmount: z.number().int().nonnegative(),
  priceCurrency: z.enum(["UAH", "USD", "EUR"]),
  priceUah: z.number().int().nonnegative(),
  priceUsd: z.number().int().nonnegative(),
  street: z.string().nullable(),
  house: z.string().nullable(),
  district: z.string().default("Франківський"),
  inZone: z.boolean().default(true),
  lat: z.number().finite().nullable(),
  lon: z.number().finite().nullable(),
  rooms: z.number().int().nullable(),
  studio: z.boolean().default(false),
  floor: z.number().int().nullable(),
  floorsTotal: z.number().int().nullable(),
  area: z.number().finite().nullable(),
  heating: z.enum(["individual", "central", "unknown"]).default("unknown"),
  seller: z.enum(["owner", "agency", "unknown"]).default("unknown"),
  phone: z.string().nullable(),
  publishedAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid publishedAt date"),
  score: z.number().int().min(1).max(5).default(3),
  internetPhoto: z.boolean().default(false),
  newAccount: z.boolean().default(false),
  remont: z
    .enum(["novobudova", "norm", "babkin", "vsratyi", "unknown"])
    .default("unknown"),
  doubleBed: z.enum(["yes", "no", "unknown"]).default("unknown"),
  bathtub: z.enum(["bathtub", "shower", "unknown"]).default("unknown"),
  washingMachine: z
    .enum(["front_load", "top_load", "none", "unknown"])
    .default("unknown"),
  roomsShown: z.number().int().min(0).default(0),
  hasKitchen: z.boolean().default(false),
  hasBathroom: z.boolean().default(false),
  hasBalcony: z.boolean().default(false),
  geminiNotes: z.array(z.string()).default([]),
  missingFields: z.array(z.string()).default([]),
  rawText: z.string().default(""),
  photos: z.array(z.string()).default([]),
  photoFilesBase64: z
    .array(
      z.object({
        filename: z.string().min(1),
        base64: z.string().min(1),
      })
    )
    .max(30)
    .optional(),
});

export async function POST(request: NextRequest) {
  if (!verifyBearerToken(request, process.env.INGEST_TOKEN)) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "invalid json" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = ingestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation failed", details: parsed.error.flatten() },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const data = parsed.data;
  const photos = data.photos
    .map(sanitizeIngestPhotoUrl)
    .filter((u): u is string => Boolean(u));

  if (data.photoFilesBase64?.length) {
    const photosDir = path.resolve(
      /*turbopackIgnore: true*/ process.env.PHOTOS_DIR ?? "/app/photos"
    );
    const photosDirPrefix = photosDir.endsWith(path.sep)
      ? photosDir
      : `${photosDir}${path.sep}`;
    await mkdir(/*turbopackIgnore: true*/ photosDir, { recursive: true });
    for (const file of data.photoFilesBase64) {
      const safeName = path
        .basename(file.filename.replace(/\\/g, "/"))
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/^\.+/, "");
      if (!safeName || safeName === "." || safeName === "..") continue;
      const destPath = path.resolve(/*turbopackIgnore: true*/ photosDir, safeName);
      if (!destPath.startsWith(photosDirPrefix)) continue;
      await writeFile(
        /*turbopackIgnore: true*/ destPath,
        Buffer.from(file.base64, "base64")
      );
      photos.push(`/api/photos/${encodeURIComponent(safeName)}`);
    }
  }

  const { photoFilesBase64: _ignored, ...rest } = data;
  void _ignored;

  const saved = await upsertListing({
    ...rest,
    photos: Array.from(new Set(photos)),
  });

  return NextResponse.json(
    { ok: true, id: saved.id },
    { headers: NO_STORE_HEADERS }
  );
}
