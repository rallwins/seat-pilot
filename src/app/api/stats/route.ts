import { NextResponse } from "next/server";
import { db, demoMode, initializeDatabase } from "@/lib/database";
import { getStats } from "@/lib/seats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  await initializeDatabase();
  const stats = await getStats(db, Date.now);
  return NextResponse.json({ ...stats, total: 500, demoMode });
}
