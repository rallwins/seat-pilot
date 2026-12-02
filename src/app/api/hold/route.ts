import { NextResponse } from "next/server";
import { db, initializeDatabase } from "@/lib/database";
import { holdSeat } from "@/lib/seats";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ reason: "INVALID_INPUT" }, { status: 400 });
  }
  const userId = (body as { userId?: unknown } | null)?.userId;
  if (typeof userId !== "string" || userId.trim().length === 0 || userId.length > 64) {
    return NextResponse.json({ reason: "INVALID_INPUT" }, { status: 400 });
  }

  await initializeDatabase();
  const result = await holdSeat(db, userId, Date.now);
  if (!result.ok) return NextResponse.json({ reason: result.reason }, { status: 409 });
  return NextResponse.json({ seatId: result.seatId, expiresAt: result.expiresAt });
}
