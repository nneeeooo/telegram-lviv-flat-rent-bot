import { NextRequest, NextResponse } from "next/server";
import {
  getAiQueuePendingCount,
  getQueue,
  getQueueUnreadCount,
} from "@/lib/store";

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("countOnly") === "1") {
    const [unreadCount, aiPendingCount] = await Promise.all([
      getQueueUnreadCount(),
      getAiQueuePendingCount(),
    ]);
    return NextResponse.json({ unreadCount, aiPendingCount });
  }
  const queue = await getQueue();
  return NextResponse.json(queue);
}
