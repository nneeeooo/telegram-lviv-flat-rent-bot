import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: "disabled_bot_sync_only",
      message: "Синхронізація відбувається автоматично напряму з Telegram-бота.",
    },
    { status: 410 }
  );
}
