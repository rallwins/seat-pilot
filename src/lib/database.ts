import { createClient, type Client } from "@libsql/client";

const isProduction = process.env.NODE_ENV === "production";
const hasTurso = Boolean(process.env.TURSO_DATABASE_URL);

export const demoMode = isProduction && !hasTurso;

const url = process.env.TURSO_DATABASE_URL || (isProduction ? "file:/tmp/seats.db" : "file:local.db");

const globalForDb = globalThis as typeof globalThis & { seatDb?: Client; seatDbReady?: Promise<void> };

export const db = globalForDb.seatDb ?? createClient({
  url,
  ...(process.env.TURSO_AUTH_TOKEN ? { authToken: process.env.TURSO_AUTH_TOKEN } : {}),
});

if (process.env.NODE_ENV !== "production") globalForDb.seatDb = db;

export async function initializeDatabase(client: Client = db): Promise<void> {
  if (client === db && globalForDb.seatDbReady) return globalForDb.seatDbReady;

  const ready = (async () => {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS seats (
        id INTEGER PRIMARY KEY,
        status TEXT NOT NULL CHECK(status IN ('available','held','sold')) DEFAULT 'available',
        holder_id TEXT NULL,
        hold_expires_at INTEGER NULL,
        sold_at INTEGER NULL
      )
    `);
    await client.execute(`
      CREATE UNIQUE INDEX IF NOT EXISTS one_seat_per_person
      ON seats(holder_id) WHERE holder_id IS NOT NULL
    `);
    await client.batch(
      Array.from({ length: 500 }, (_, index) => ({
        sql: "INSERT OR IGNORE INTO seats (id, status) VALUES (?, 'available')",
        args: [index + 1],
      })),
      "write",
    );
  })();

  if (client === db) globalForDb.seatDbReady = ready;
  return ready;
}
