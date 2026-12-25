import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  if (
    !filename ||
    filename.includes("\0") ||
    filename.includes("/") ||
    filename.includes("\\") ||
    filename === "." ||
    filename === ".." ||
    filename.startsWith(".")
  ) {
    return NextResponse.json({ error: "invalid filename" }, { status: 400 });
  }

  const safeName = path.basename(filename);
  if (safeName !== filename || safeName.startsWith(".")) {
    return NextResponse.json({ error: "invalid filename" }, { status: 400 });
  }

  const photosDir = path.resolve(
    /*turbopackIgnore: true*/ process.env.PHOTOS_DIR ?? "/app/photos"
  );
  const photosDirPrefix = photosDir.endsWith(path.sep)
    ? photosDir
    : `${photosDir}${path.sep}`;
  const fullPath = path.resolve(/*turbopackIgnore: true*/ photosDir, safeName);
  if (!fullPath.startsWith(photosDirPrefix)) {
    return NextResponse.json({ error: "invalid filename" }, { status: 400 });
  }

  try {
    const buf = await readFile(/*turbopackIgnore: true*/ fullPath);
    const ext = path.extname(safeName).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=604800, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
}
