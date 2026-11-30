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
- **Freight** — measure the pallets once an order is wrapped, price it with
  two freight brokers side by side, and make the booking from the quote. A
  booking sync reads the brokers' consignments back, matches them to orders on
  draft number, PO, invoice, weight, pallets and destination, and books or
  sends out the order on its own when the match is certain — or asks "is this
  the one?" when it isn't. Out for delivery follows each pallet until the
  carrier's tracking says it has arrived.
- **Live stock** — finished boxes on the shelf, corrected in place with a
  reason recorded against whoever changed it, plus a weekly stock check that
  walks the shelf row by row and fixes what's wrong as it goes.
- **To manufacture** — what's short across every open order, minus what's
  already in stock. Calculated rather than stored, so it can't drift.
- **Timesheets** — everyone logs their own hours; admins export the pay week
  for payroll.
- **Manufacturing log** — who made what, and when; a wrong run is corrected
  or deleted and the shelf moves with it.
- **Sales** — fourteen months of orders as trends, client rhythms, who's due
  a reorder and who has changed, filterable by product and size.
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
| ![Freight](public/screens/freight.png) **Freight** — wrapped, booked and out for delivery, with the booking sync on top | ![Freight quotes](public/screens/freight-quotes.png) **Quotes** — two brokers side by side, booked from the quote | ![Sales](public/screens/sales.png) **Sales** — trends, client rhythms, who's due a reorder |
| ![Stock check](public/screens/stock-check.png) **Stock check** — the weekly walk of the shelf | ![Manufacturing log](public/screens/manufacturing-log.png) **Manufacturing log** — who made what, correctable | |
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

**The demo backend** (`src/demo/`) — a stand-in for the Supabase client: a
dozen tables, the RPCs ported from SQL, realtime as a no-op. The freight
brokers are simulated too: prices come from an invented rate card, and the
booking sync only ever sees drafts you made — create one, press *Check now*,
and watch the order book itself.

## Running locally

```bash
npm install
npm run dev
npm test          # 900+ tests
```

No environment variables, no `.env`, nothing to connect to. The demo's database
is built in the browser on every page load.

## Licence

Published for portfolio purposes. See [LICENSE](LICENSE).
