# Kestrel Clean

A progressive web app for running a chemical manufacturer's warehouse floor:
orders, live stock, what needs making, and timesheets.

**Live demo:** [warehouse-ops-demo.vercel.app](https://warehouse-ops-demo.vercel.app/) — sign in with PIN `1234`

![Kestrel Clean](public/hero.png)

---

## What it does

The warehouse ran on a group chat, a whiteboard and a pile of spreadsheets.
Nobody could say what was actually on the shelf, and orders got wrapped before
anyone noticed a line was short.

- **Orders** — photograph an invoice and an AI reads it into a draft you check
  before anything is created, or type it in. Each line tracks as
  `allocated/needed` through picking, wrapping and dispatch.
- **Live stock** — finished boxes on the shelf, corrected in place with a
  reason recorded against whoever changed it.
- **To manufacture** — what's short across every open order, minus what's
  already in stock. Calculated rather than stored, so it can't drift.
- **Timesheets** — everyone logs their own hours; admins export the pay week
  for payroll.
- **Reports** — a product × size grid of everything made, by day, week or month.
- **Installable** — runs as a PWA on the phones people already carry.

## Stack

React 19 · TypeScript · Vite · Tailwind CSS · Supabase (Postgres, Auth, RLS,
Realtime, Edge Functions) · deployed on Vercel.

## This repo is the demo

The production instance holds a real business's customers and stock, so this is
a clone with invented data. It runs the whole app against an in-memory database
built fresh on every page load — no server, no keys, nothing to leak. Every
visitor gets their own copy and a refresh puts it back, so break whatever you
like.

The business rules in `src/demo/rpc.ts` are ported from the SQL by hand, error
codes and all. A demo that quietly cheats isn't much of a demo.

## A look around

| | | |
|---|---|---|
| ![To manufacture](public/screens/to-manufacture.png) **To manufacture** — what's short, minus what's in stock | ![Live stock](public/screens/stock.png) **Live stock** — by product or by size, corrected in place | ![Record manufacturing](public/screens/record-manufacturing.png) **Record a run** — and choose which orders it fills |
| ![Reports](public/screens/reports-made.png) **Reports** — everything made, exportable | ![Shifts](public/screens/shifts.png) **Shifts** — own hours, Thursday-to-Wednesday pay week | ![Users](public/screens/admin-users.png) **Users** — roles, PINs, deactivation |
| ![Kestrel Home](public/screens/kestrel-home.png) **Sister company** — no sizes, no stock, just what was made | ![Light mode](public/screens/orders-light.png) **Light mode** — follows the phone, or pick one | |

## Worth a look

**Two rules that look like bugs for about ten seconds.** Wrapping an order
that's still short records the shortfall as manufactured — if a pallet went out
complete then those boxes existed, and somebody forgot to write it down.
Manufacturing fills whole orders or none: make 10 when the oldest order needs
12 and it gets nothing, because a part-filled pallet can't ship, so
half-filling two orders strands both.

**Row Level Security** (`supabase/migrations/`) — access control lives in the
database. Every write goes through a `SECURITY DEFINER` function so no client
can bend a rule, advisory locks stop two phones on the floor racing each other
into negative stock, and one migration refuses to apply unless it can prove it
closed the hole it was written for.

**Scanning** (`src/lib/scan.ts`) — the photo goes to an external AI workflow
behind an authenticated proxy, and every field of the reply is checked before
it reaches the screen. iPhone HEIC is caught and converted in the browser,
because the vision model rejects it and "try again" is useless advice.

**The demo backend** (`src/demo/`) — a stand-in for the Supabase client: six
tables, nineteen RPCs, realtime as a no-op. About 400 lines instead of a hosted
database.

## Running locally

```bash
npm install
npm run dev
npm test          # 265 tests
```

No environment variables, no `.env`, nothing to connect to. The demo's database
is built in the browser on every page load.

## Licence

Published for portfolio purposes. See [LICENSE](LICENSE).
