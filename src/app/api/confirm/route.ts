import { NextResponse } from "next/server";
import { db, initializeDatabase } from "@/lib/database";
import { confirmSeat } from "@/lib/seats";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ reason: "INVALID_INPUT" }, { status: 400 });
  }
  const input = body as { userId?: unknown; seatId?: unknown } | null;
  if (
    typeof input?.userId !== "string" || input.userId.trim().length === 0 || input.userId.length > 64 ||
    !Number.isInteger(input.seatId) || Number(input.seatId) < 1 || Number(input.seatId) > 500
  ) {
    return NextResponse.json({ reason: "INVALID_INPUT" }, { status: 400 });
  }

  await initializeDatabase();
  const result = await confirmSeat(db, input.userId, Number(input.seatId), Date.now);
  if (!result.ok) return NextResponse.json({ reason: result.reason }, { status: 409 });
  return NextResponse.json({ seatId: result.seatId });
}
