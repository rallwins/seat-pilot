# Seat Pilot design

## Pieces and data

The browser talks to stateless Next.js route handlers, which use `@libsql/client` to access one SQL database as the source of truth. Local development uses `file:local.db`; tests create independent `:memory:` databases; production uses Turso when configured. If Turso is not configured in production, the app uses `/tmp/seats.db` and labels the page as demo mode because instances do not share that state.

```text
Browser (seat picker, stats) --> Next.js API (any instance) --> libSQL/Turso
                                      |                         seats 1..500
                                      +--> file:/tmp/seats.db in demo mode
```

The `seats` table stores an integer seat ID, `available`/`held`/`sold` status, optional holder ID, hold expiry in epoch milliseconds, and sale time. A partial unique index on non-null `holder_id` enforces one seat per person across held and sold seats. Startup uses `INSERT OR IGNORE` to seed IDs 1–500 safely.

## Detailed request flow

```mermaid
flowchart TD
    subgraph Browser["Browser (single seat-picker session)"]
        A["Generate guest- ID or accept user edit"]
        B["POST /api/hold"]
        C["POST /api/confirm"]
        D["GET /api/stats every 2 seconds"]
        E["Update hold countdown and UI message"]
    end

    subgraph Next["Next.js route handlers"]
        H1["Parse JSON"]
        H2["Validate non-empty user ID, max 64"]
        H3["initializeDatabase()"]
        H4["holdSeat(db, userId, Date.now)"]
        C1["Validate user ID and seat ID 1..500"]
        C2["initializeDatabase()"]
        C3["confirmSeat(db, userId, seatId, Date.now)"]
        S1["initializeDatabase()"]
        S2["getStats(db, Date.now)"]
    end

    subgraph SQL["libSQL source of truth"]
        I1["Create seats table"]
        I2["Create partial unique holder index"]
        I3["INSERT OR IGNORE seed 1..500"]
        R1["UPDATE expired holds to available"]
        R2["Allocate lowest available seat"]
        R3["Find existing held or sold seat"]
        R4["UNIQUE holder constraint"]
        K1["Conditional UPDATE held to sold"]
        P1["COUNT available / held / sold"]
    end

    A --> B --> H1 --> H2
    H2 -->|"valid"| H3 --> I1 --> I2 --> I3 --> H4
    H2 -->|"invalid JSON or ID"| X1["400 INVALID_INPUT"]
    H4 --> R1 --> R2
    R2 -->|"row allocated"| R3 --> OKH["200 seatId + expiresAt"]
    R2 -->|"no matching available row"| R3
    R3 -->|"existing seat found"| OKH
    R3 -->|"no existing seat"| SOLD["409 SOLD_OUT"]
    R2 -. "unique holder race" .-> R4
    R4 -. "rolled back; retry lookup" .-> R3

    A --> C --> C1 -->|"valid"| C2 --> C3
    C1 -->|"invalid"| X1
    C3 --> K1
    K1 -->|"holder, held, and unexpired"| OKC["200 confirmed seat"]
    K1 -->|"owner/status/expiry mismatch"| BADH["409 HOLD_EXPIRED_OR_NOT_YOURS"]

    D --> S1 --> S2 --> P1 --> STATS["200 counts + demoMode"]

    OKH --> E
    OKC --> E
    SOLD --> E
    BADH --> E
    X1 --> E
    STATS --> E
```

### Hold sequence

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant Hold as POST /api/hold
    participant DB as libSQL

    User->>UI: Enter or keep user ID
    User->>UI: Click Hold a seat
    UI->>Hold: { userId }
    Hold->>Hold: Parse JSON and validate user ID
    alt Invalid input
        Hold-->>UI: 400 INVALID_INPUT
        UI-->>User: Ask for a valid user ID
    else Valid input
        Hold->>DB: Initialize table, index, and 500 seats
        Hold->>DB: Write batch<br/>1. Release holds with expiry <= now
        Hold->>DB: 2. Update lowest available row to held<br/>for user, expiry = now + 5 min
        Hold->>DB: 3. Select the user's held/sold seat

        alt Seat or sold seat found
            DB-->>Hold: User seat row
            Hold-->>UI: 200 seatId, expiresAt
            UI-->>User: Start five-minute countdown
        else Same-user uniqueness race
            DB-->>Hold: Unique constraint error
            Hold->>DB: Find user's committed seat
            DB-->>Hold: Existing seat row
            Hold-->>UI: 200 seatId, expiresAt
        else No available seats
            DB-->>Hold: No user seat
            Hold-->>UI: 409 SOLD_OUT
            UI-->>User: All seats are taken
        end
    end
```

### Confirm sequence

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant Confirm as POST /api/confirm
    participant DB as libSQL

    User->>UI: Click Confirm seat before countdown reaches zero
    UI->>Confirm: { userId, seatId }
    Confirm->>Confirm: Validate user ID and integer seat ID 1..500
    alt Invalid input
        Confirm-->>UI: 400 INVALID_INPUT
    else Valid input
        Confirm->>DB: Conditional UPDATE held -> sold
        Note over DB: WHERE id = seatId AND holder_id = userId<br/>AND status = held AND expiry > now
        alt Update succeeds
            DB-->>Confirm: Returning seat ID
            Confirm-->>UI: 200 seatId
            UI-->>User: Seat confirmed
        else Hold expired, wrong seat, or wrong user
            DB-->>Confirm: No matching row
            Confirm-->>UI: 409 HOLD_EXPIRED_OR_NOT_YOURS
            UI-->>User: Clear local hold and offer another attempt
        end
    end
```

### Seat state machine

```mermaid
stateDiagram-v2
    [*] --> Available: Database initialization seeds 1..500

    Available --> Held: Hold request allocates lowest available row
    Held --> Available: Next hold write releases expiry <= now
    Held --> Sold: Confirm matches holder, seat, and unexpired hold
    Sold --> Sold: Hold request returns the user's existing sold seat
    Available --> Available: Hold request finds no seat and returns SOLD_OUT
    Held --> Available: Demo reset deletes and re-seeds all 500 rows
    Sold --> Available: Demo reset deletes and re-seeds all 500 rows

    note right of Held
        holder_id is set
        hold_expires_at = now + 5 minutes
    end note

    note right of Sold
        holder_id remains set
        sold_at is recorded
    end note

    note right of Available
        holder_id = null
        hold_expires_at = null
    end note
```

The browser polls stats every two seconds. Stats classify a held row as available when `hold_expires_at <= now`, as held while the expiry is later, and sold otherwise. This means a stale held row can be visually available before the next hold request physically clears it.

## Hold and confirm

`POST /api/hold` validates a user ID and starts a write transaction. It first releases expired holds, then returns the user's existing held or sold seat if present. Otherwise it conditionally updates the lowest available seat to held with a five-minute expiry and returns that row. The conditional `UPDATE ... WHERE status='available'` is the allocation guard: concurrent writers cannot claim a row after it stops being available. The unique holder index handles the separate same-user race; on a uniqueness error, the transaction rolls back and the code returns that user's committed seat.

`POST /api/confirm` conditionally changes the specified seat from the current user's unexpired hold to sold and records `sold_at`. If the owner, status, or expiry condition no longer matches, it returns `HOLD_EXPIRED_OR_NOT_YOURS`. Stats treat holds whose expiry is at or before the current time as available even before a later hold request cleans them up.

## Decision and scale

The decision I was least sure about was lazy expiry in the write path instead of a background sweeper or database TTL. Lazy expiry avoids extra infrastructure and keeps the hold path self-contained; it does mean stale rows remain until a write, while stats account for them as available. I would consider a per-minute cron sweeper if operational visibility or cleanup latency mattered more. For a larger design, I would consider Redis `SET NX PX 300000` for holds with Postgres for sales.

The concurrency test uses an in-process libSQL database, which serializes writes. It proves that the SQL guard and uniqueness constraint preserve invariants in this setup; it is not a distributed database load test.

At 10x the crowd (5,000+ people at 10:00), I would add a waiting-room/queue token at the edge, rate limit per user, use Redis for holds, use Postgres `SELECT ... FOR UPDATE SKIP LOCKED`, and add idempotency keys on confirm. The hot path is one row update per request, so the likely bottleneck is database connections, not the 500 seats.
