# Seat Pilot design

## Pieces and data

The browser talks to stateless Next.js route handlers, which use `@libsql/client` to access one SQL database as the source of truth. Local development uses `file:local.db`; tests create independent `:memory:` databases; production uses Turso when configured. If Turso is not configured in production, the app uses `/tmp/seats.db` and labels the page as demo mode because instances do not share that state.

```text
Browser (seat picker, stats) --> Next.js API (any instance) --> libSQL/Turso
                                      |                         seats 1..500
                                      +--> file:/tmp/seats.db in demo mode
```

The `seats` table stores an integer seat ID, `available`/`held`/`sold` status, optional holder ID, hold expiry in epoch milliseconds, and sale time. A partial unique index on non-null `holder_id` enforces one seat per person across held and sold seats. Startup uses `INSERT OR IGNORE` to seed IDs 1–500 safely.

## Hold and confirm

`POST /api/hold` validates a user ID and starts a write transaction. It first releases expired holds, then returns the user's existing held or sold seat if present. Otherwise it conditionally updates the lowest available seat to held with a five-minute expiry and returns that row. The conditional `UPDATE ... WHERE status='available'` is the allocation guard: concurrent writers cannot claim a row after it stops being available. The unique holder index handles the separate same-user race; on a uniqueness error, the transaction rolls back and the code returns that user's committed seat.

`POST /api/confirm` conditionally changes the specified seat from the current user's unexpired hold to sold and records `sold_at`. If the owner, status, or expiry condition no longer matches, it returns `HOLD_EXPIRED_OR_NOT_YOURS`. Stats treat holds whose expiry is at or before the current time as available even before a later hold request cleans them up.

## Decision and scale

The decision I was least sure about was lazy expiry in the write path instead of a background sweeper or database TTL. Lazy expiry avoids extra infrastructure and keeps the hold path self-contained; it does mean stale rows remain until a write, while stats account for them as available. I would consider a per-minute cron sweeper if operational visibility or cleanup latency mattered more. For a larger design, I would consider Redis `SET NX PX 300000` for holds with Postgres for sales.

The concurrency test uses an in-process libSQL database, which serializes writes. It proves that the SQL guard and uniqueness constraint preserve invariants in this setup; it is not a distributed database load test.

At 10x the crowd (5,000+ people at 10:00), I would add a waiting-room/queue token at the edge, rate limit per user, use Redis for holds, use Postgres `SELECT ... FOR UPDATE SKIP LOCKED`, and add idempotency keys on confirm. The hot path is one row update per request, so the likely bottleneck is database connections, not the 500 seats.
