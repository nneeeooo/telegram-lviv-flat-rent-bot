import { NextRequest, NextResponse } from "next/server";
import { getQueue, getQueueUnreadCount } from "@/lib/store";

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("countOnly") === "1") {
    const unreadCount = await getQueueUnreadCount();
    return NextResponse.json({ unreadCount });
  }
  const queue = await getQueue();
  return NextResponse.json(queue);
}
