import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  const safeName = path.basename(filename);
  if (safeName !== filename || safeName.startsWith(".")) {
    return NextResponse.json({ error: "invalid filename" }, { status: 400 });
  }

  const photosDir = process.env.PHOTOS_DIR ?? "/app/photos";
  const fullPath = path.join(/*turbopackIgnore: true*/ photosDir, safeName);

  try {
    const buf = await readFile(/*turbopackIgnore: true*/ fullPath);
    const ext = path.extname(safeName).toLowerCase();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": MIME_BY_EXT[ext] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=604800, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
}
