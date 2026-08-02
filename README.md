# Enzyme Wizard — live demo

A warehouse operations app for a chemicals manufacturer: orders, live stock,
manufacturing and timesheets, built for people standing on a warehouse floor
holding a phone in one hand.

**[Try it →](#)** · PIN **1234**

This is a working demo of a system in daily production use. The data is
invented; nothing here comes from the real business.

## The demo runs without a backend

The production app talks to Supabase — Postgres, row-level security, and the
business rules written as `SECURITY DEFINER` functions so no client can bend
them. Those migrations are in `supabase/migrations` and are worth reading; they
are where the real design lives.

The demo replaces that one file (`src/lib/supabase.ts`) with an in-memory
database built fresh on every page load. That gives three things at once:

- **Every visitor gets their own world.** Nobody can affect anybody else.
- **A refresh puts it back.** Break whatever you like.
- **Nothing to host and nothing to leak.** No keys, no server, no database.

The business rules in `src/demo/rpc.ts` are hand-ported from the SQL, error
codes and validation order included, so the demo behaves as the real app does.
The point of a demo is undermined if it quietly cheats.

## Two rules worth knowing before you press things

**Wrapping an order that is still short records the shortfall as
manufactured.** If a pallet went out complete, those boxes existed and somebody
forgot to record making them. Inferring the production is more honest than
letting the books show goods that never were.

**Manufacturing fills whole orders or none.** Make 10 boxes when the oldest
order needs 12, and that order gets nothing — the batch moves to one it can
finish. A part-filled pallet cannot ship, so half-filling two orders strands
both.

Both look like bugs for about ten seconds, which is why they are the first
thing the manual explains.

## Worth a look

| | |
|---|---|
| `supabase/migrations` | The real schema: RLS, security-definer RPCs, advisory locks against two phones racing, and a migration that refuses to apply unless it actually closed the hole it was written for |
| `src/demo/rpc.ts` | The same rules in TypeScript |
| `docs/USER_MANUAL.md` | Written for an AI support assistant rather than a person — every rule carries its reason |

## Running it

```bash
npm install
npm run dev
```

`npm test` runs the suite. `src/demo/demo.test.ts` checks the demo backend
enforces the same rules as production.
