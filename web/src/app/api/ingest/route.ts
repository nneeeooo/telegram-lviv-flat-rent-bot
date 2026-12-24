import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyBearerToken } from "@/lib/auth";
import { upsertListing } from "@/lib/store";

const ingestSchema = z.object({
  id: z.string().min(1),
  externalId: z.string().min(1),
  source: z.enum(["olx", "lun", "domria", "viktor"]),
  sourceLabel: z.string().min(1),
  url: z.string().min(1),
  title: z.string().min(1),
  priceAmount: z.number().int().nonnegative(),
  priceCurrency: z.enum(["UAH", "USD", "EUR"]),
  priceUah: z.number().int().nonnegative(),
  priceUsd: z.number().int().nonnegative(),
  street: z.string().nullable(),
  house: z.string().nullable(),
  district: z.string().default("Франківський"),
  inZone: z.boolean().default(true),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  rooms: z.number().int().nullable(),
  studio: z.boolean().default(false),
  floor: z.number().int().nullable(),
  floorsTotal: z.number().int().nullable(),
  area: z.number().nullable(),
  heating: z.enum(["individual", "central", "unknown"]).default("unknown"),
  seller: z.enum(["owner", "agency", "unknown"]).default("unknown"),
  phone: z.string().nullable(),
  publishedAt: z.string(),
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
  roomsShown: z.number().int().default(0),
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
    .optional(),
});

export async function POST(request: NextRequest) {
  if (!verifyBearerToken(request, process.env.INGEST_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const parsed = ingestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const photos = [...data.photos];

  if (data.photoFilesBase64?.length) {
    const photosDir = process.env.PHOTOS_DIR ?? "/app/photos";
    await mkdir(photosDir, { recursive: true });
    for (const file of data.photoFilesBase64) {
      const safeName = path.basename(file.filename).replace(/[^a-zA-Z0-9._-]/g, "_");
      if (!safeName) continue;
      await writeFile(
        path.join(/*turbopackIgnore: true*/ photosDir, safeName),
        Buffer.from(file.base64, "base64")
      );
      photos.push(`/api/photos/${encodeURIComponent(safeName)}`);
    }
  }

  const { photoFilesBase64: _ignored, ...rest } = data;
  void _ignored;

  const saved = await upsertListing({
    ...rest,
    photos,
  });

  return NextResponse.json({ ok: true, id: saved.id });
}
