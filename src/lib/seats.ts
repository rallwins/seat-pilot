import type { Client, Transaction } from "@libsql/client";

const HOLD_DURATION_MS = 5 * 60 * 1000;
const RELEASE_EXPIRED_SQL = `UPDATE seats SET status='available', holder_id=NULL, hold_expires_at=NULL
  WHERE status='held' AND hold_expires_at <= ?`;

type SeatRow = { id: number; status: "available" | "held" | "sold"; holder_id: string | null; hold_expires_at: number | null };

export type HoldResult =
  | { ok: true; seatId: number; expiresAt: number | null }
  | { ok: false; reason: "SOLD_OUT" };

export async function releaseExpired(db: Client | Transaction, now: number): Promise<void> {
  await db.execute({ sql: RELEASE_EXPIRED_SQL, args: [now] });
}

async function findUserSeat(db: Client | Transaction, userId: string): Promise<SeatRow | undefined> {
  const result = await db.execute({
    sql: `SELECT id, status, holder_id, hold_expires_at FROM seats
          WHERE holder_id = ? ORDER BY id LIMIT 1`,
    args: [userId],
  });
  return result.rows[0] as unknown as SeatRow | undefined;
}

function resultFor(row: SeatRow): HoldResult {
  return { ok: true, seatId: row.id, expiresAt: row.status === "held" ? row.hold_expires_at : null };
}

export async function holdSeat(db: Client, userId: string, now: () => number): Promise<HoldResult> {
  const timestamp = now();
  try {
    const results = await db.batch([
      { sql: RELEASE_EXPIRED_SQL, args: [timestamp] },
      {
        sql: `UPDATE seats
              SET status='held', holder_id=?, hold_expires_at=?
              WHERE id=(SELECT id FROM seats WHERE status='available' ORDER BY id LIMIT 1)
                AND status='available'
                AND NOT EXISTS (SELECT 1 FROM seats WHERE holder_id=?)
              RETURNING id`,
        args: [userId, timestamp + HOLD_DURATION_MS, userId],
      },
      {
        sql: "SELECT id, status, holder_id, hold_expires_at FROM seats WHERE holder_id=? LIMIT 1",
        args: [userId],
      },
    ], "write");
    const row = results[2].rows[0] as unknown as SeatRow | undefined;
    if (row) return resultFor(row);
    return { ok: false, reason: "SOLD_OUT" };
  } catch (error) {
    const existing = await findUserSeat(db, userId);
    if (existing) return resultFor(existing);
    throw error;
  }
}

export async function confirmSeat(
  db: Client,
  userId: string,
  seatId: number,
  now: () => number,
): Promise<{ ok: true; seatId: number } | { ok: false; reason: "HOLD_EXPIRED_OR_NOT_YOURS" }> {
  const timestamp = now();
  const result = await db.execute({
    sql: `UPDATE seats SET status='sold', sold_at=?
          WHERE id=? AND holder_id=? AND status='held' AND hold_expires_at > ?
          RETURNING id`,
    args: [timestamp, seatId, userId, timestamp],
  });
  if (result.rows[0]) return { ok: true, seatId: Number(result.rows[0].id) };
  return { ok: false, reason: "HOLD_EXPIRED_OR_NOT_YOURS" };
}

export async function getStats(db: Client, now: () => number): Promise<{ available: number; held: number; sold: number }> {
  const timestamp = now();
  const result = await db.execute({
    sql: `SELECT
            SUM(CASE WHEN status='available' OR (status='held' AND hold_expires_at <= ?) THEN 1 ELSE 0 END) AS available,
            SUM(CASE WHEN status='held' AND hold_expires_at > ? THEN 1 ELSE 0 END) AS held,
            SUM(CASE WHEN status='sold' THEN 1 ELSE 0 END) AS sold
          FROM seats`,
    args: [timestamp, timestamp],
  });
  const row = result.rows[0];
  return { available: Number(row.available), held: Number(row.held), sold: Number(row.sold) };
}

export async function resetSeats(db: Client): Promise<void> {
  await db.execute("DELETE FROM seats");
  await db.batch(
    Array.from({ length: 500 }, (_, index) => ({
      sql: "INSERT INTO seats (id, status) VALUES (?, 'available')",
      args: [index + 1],
    })),
    "write",
  );
}
