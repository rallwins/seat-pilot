import { NextResponse } from "next/server";
import { db, initializeDatabase } from "@/lib/database";
import { resetSeats } from "@/lib/seats";

export const runtime = "nodejs";

export async function POST() {
  if (process.env.ALLOW_RESET !== "true") return NextResponse.json({ reason: "NOT_FOUND" }, { status: 404 });
  await initializeDatabase();
  await resetSeats(db);
  return NextResponse.json({ ok: true });
}
