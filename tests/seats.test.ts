import { createClient, type Client } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initializeDatabase } from "../src/lib/database";
import { confirmSeat, holdSeat, getStats } from "../src/lib/seats";

describe("seat holds", () => {
  let db: Client;
  let timestamp: number;
  const now = () => timestamp;

  beforeEach(async () => {
    db = createClient({ url: ":memory:" });
    timestamp = 1_700_000_000_000;
    await initializeDatabase(db);
  });

  afterEach(async () => db.close());

  it("holds and confirms a seat, and returns the same seat on another hold", async () => {
    const first = await holdSeat(db, "person-1", now);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(await confirmSeat(db, "person-1", first.seatId, now)).toEqual({ ok: true, seatId: first.seatId });
    expect(await holdSeat(db, "person-1", now)).toEqual({ ok: true, seatId: first.seatId, expiresAt: null });
    expect((await getStats(db, now)).sold).toBe(1);
  });

  it("expires a hold without sleeping and makes the seat available", async () => {
    const first = await holdSeat(db, "person-1", now);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    timestamp += 5 * 60 * 1000 + 1;
    expect(await confirmSeat(db, "person-1", first.seatId, now)).toEqual({
      ok: false,
      reason: "HOLD_EXPIRED_OR_NOT_YOURS",
    });
    const second = await holdSeat(db, "person-2", now);
    expect(second).toEqual({ ok: true, seatId: first.seatId, expiresAt: timestamp + 5 * 60 * 1000 });
  });

  it("allows exactly 500 of 1,000 distinct users to hold unique seats", async () => {
    const results = await Promise.all(Array.from({ length: 1000 }, (_, index) => holdSeat(db, `person-${index}`, now)));
    const successes = results.filter((result) => result.ok);
    const failures = results.filter((result) => !result.ok);
    expect(successes).toHaveLength(500);
    expect(failures).toHaveLength(500);
    expect(new Set(successes.map((result) => result.ok && result.seatId)).size).toBe(500);
    const rows = await db.execute("SELECT COUNT(*) AS count, COUNT(DISTINCT holder_id) AS holders FROM seats WHERE status='held'");
    expect(Number(rows.rows[0].count)).toBe(500);
    expect(Number(rows.rows[0].holders)).toBe(500);
  });

  it("gives one seat to a user making 20 concurrent hold requests", async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => holdSeat(db, "same-person", now)));
    expect(results.every((result) => result.ok)).toBe(true);
    const seatIds = results.map((result) => result.ok && result.seatId);
    expect(new Set(seatIds).size).toBe(1);
    const rows = await db.execute("SELECT COUNT(*) AS count FROM seats WHERE holder_id='same-person'");
    expect(Number(rows.rows[0].count)).toBe(1);
  });
});
