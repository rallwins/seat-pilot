# Seat Pilot

A small seat reservation demo built with Next.js App Router, TypeScript, and libSQL. It seeds 500 seats, gives each user one five-minute hold, supports confirmation, and displays live availability.

## Run and test

```sh
npm run dev
```

```sh
npm test
```

The first request initializes and seeds the local `file:local.db` database. To run a production build, use `npm run build`.

## Deployment

Live Vercel URL: [https://seat-pilot.vercel.app](https://seat-pilot.vercel.app).

Import this repo in Vercel; optionally set `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` for shared state. When `TURSO_DATABASE_URL` is absent in production, the app uses `/tmp/seats.db` and shows a visible demo-mode banner because state is per instance. `ALLOW_RESET=true` enables the demo reset endpoint.

## Reflection

**What did you build?** A single-page seat picker with one five-minute hold per user, confirmation, expiry, and live seat counts, backed by SQL constraints and conditional updates.

**How did you use the coding agent?** I used a coding agent to turn the brief into a small implementation plan, write the application and tests, and document the tradeoffs. The design keeps allocation rules in a testable library rather than the UI.

**What would you change with more time?** I would exercise the transaction behavior against a shared Turso deployment, add request rate limiting and confirm idempotency keys, and deploy a waiting room before increasing the crowd size.

## Database configuration

Local development uses `file:local.db`. Tests use isolated `:memory:` databases. Production should use Turso credentials configured in Vercel project settings. `.env.example` contains empty placeholders; put local values in the untracked `.env.local` file.
