# Kestrel Clean — Reference Manual

**Audience:** an AI assistant answering questions from warehouse staff about this app.

**How to use this document.** Everything below is a factual description of how the
app behaves. Where a rule has a reason, the reason is given — staff usually ask
"why did it do that", not "what button do I press". Where the app deliberately
does *not* do something, that is stated too; the section **What the app does not
do** at the end exists so you can say "it doesn't do that" with confidence
instead of inventing a feature.

If a user's question is not covered here, say so rather than guessing. Wrong
answers about stock or hours cost real money.

---

## 1. What this app is

Kestrel Clean is a warehouse operations app for an Australian cleaning-chemicals
manufacturer. It tracks four things:

1. **Orders** — what customers have asked for, and how much of it is ready.
2. **Live stock** — finished goods on the shelf, counted in boxes.
3. **Manufacturing** — what was made, on what day.
4. **Shifts** — who worked, and for how long.

It runs in a phone browser and can be installed to the home screen. It is used
on the warehouse floor, standing up, often one-handed.

There is a second, much smaller company inside the app called **Kestrel Home**,
which shares the staff and the building but nothing else. See §11.

**All times and dates are Melbourne time** (`Australia/Melbourne`), everywhere,
without exception. A shift logged at 8am is filed under that Melbourne day even
if the server is elsewhere.

---

## 2. Vocabulary

Getting these words right matters, because the app is precise about them and
staff are not always.

| Term | Meaning |
|---|---|
| **Box** | The unit of everything. Stock, orders, and manufacturing are all counted in boxes, never bottles. |
| **Pack size** | Bottles per box. Fixed per size (see §3). Used only to explain what a box contains — you never enter bottles. |
| **Size** | One of `500ml`, `750ml`, `1L`, `5L`, `10L`, `20L`. |
| **Drum** | A 10L or 20L container. One drum per box. |
| **Line** | One product + size + quantity on an order. |
| **Needed** | How many boxes the customer asked for on that line. |
| **Allocated** | How many boxes are physically set aside for that line. |
| **Short** | `needed − allocated`. A line with any shortfall is "short". |
| **Outstanding** | Total still short across every in-progress order. |
| **Empty / empties** | Bare bottles, not filled product. See §8. |
| **Pay week** | **Thursday to Wednesday.** Not Monday-to-Sunday. This trips people up. |

---

## 3. Sizes reference

| Size | Bottles per box | Box weight |
|---|---|---|
| 500ml | 9 | 5 kg |
| 750ml | 9 | 7 kg |
| 1L | 9 | 9 kg |
| 5L | 3 | 15 kg |
| 10L | 1 | 10 kg |
| 20L | 1 | 20 kg |

Box weight is used to show a wrapped order's pallet weight. Empty-bottle lines
contribute **no** weight, because they were never boxes of product.

---

## 4. Signing in

- Log in with a **4-digit PIN**. There is no username — the PIN identifies the
  person on its own, so no two active people can share one.
- **You log in once per day.** After the first PIN of the Melbourne day, the app
  stays open — closing it, or restarting the phone, does not cost another login.
  At the start of the next day it asks once more.
- Signing in counts as that day's check. You should never be asked for your PIN
  twice in a row.

### If the PIN is refused

- **"Incorrect PIN"** — the PIN is wrong. Not a system problem.
- **"Too many attempts. Try again in N minutes"** — too many *wrong* PINs have
  come from the warehouse recently. Correct PINs do not count towards this, and
  a single successful login clears it. It always lifts by itself within 15
  minutes; there is nothing to unlock and nobody to ring. Anyone already signed
  in is unaffected, so the quickest route is to use a phone that is already
  logged in.
- **"Can't reach the server"** — network, not credentials. Check the wifi.

Changing your own PIN: **Settings → Change your PIN**. You need your current PIN
to set a new one. A PIN already used by somebody else is refused.

Admins and owners can see and reset other people's PINs — see §12.

---

## 5. Getting around

The sidebar opens from the top-left. The top bar stays visible while scrolling,
so navigation is always one tap away.

| Group | Page | Who can see it |
|---|---|---|
| Today | Dashboard | everyone |
| Orders | Orders | everyone |
| Orders | Scan an order | everyone |
| Manufacturing | To manufacture | everyone |
| Manufacturing | Record manufacturing | everyone |
| Warehouse | Live stock | everyone |
| Warehouse | Shifts | everyone |
| Warehouse | Kestrel Home | everyone |
| Office | Reports | **admin / owner only** |
| Office | Sales | **admin / owner only** — not built yet |
| Office | Admin settings | **admin / owner only** |

Employees do not see the Office group at all. If an employee somehow reaches one
of those addresses, they are sent back to the Dashboard.

**Settings** (theme, change PIN) is available to everyone and is not in the Office
group.

---

## 6. The Dashboard

The home screen. Everything on it is a live count, not a snapshot.

- **Products to manufacture** — every product+size short across all open orders,
  with how many boxes to make. Green edge when there is work, grey when there
  isn't. Opens the full To manufacture page.
- **Scan an order** / **Record manufacturing** — the two most-used actions.
- **Orders in progress** — orders awaiting wrapping, showing `done/total` lines
  each. Amber edge when there are any.
- **Wrapped** — how many orders are wrapped and waiting to go out.
- **Made today** — total boxes recorded today. Everyone sees the number; only
  admins can open Reports for the breakdown. Closed by default.

Sections collapse by tapping the header. The counts are readable with a section
shut.

---

## 7. Orders

### The lifecycle

```
   scanned or entered
          ↓
    IN PROGRESS  ←──── unwrap ────┐
          ↓ wrap                  │
       WRAPPED  ─────────────────-┘
          ↓ send out
      (archived — leaves the app)
```

**In progress** — being picked and filled. Editable.
**Wrapped** — on a pallet, ready to leave. Not editable; unwrap it first.
**Sent out** — gone. The order leaves the Orders page permanently and is kept
only for analysis. It cannot be brought back.

### What an order card shows

- Customer name and invoice number.
- A status badge: **Ready to wrap**, **N short**, or **Wrapped · N kg**.
- A progress bar of lines filled.
- Each line as `allocated/needed`, **colour-coded**: green when the line is
  full, amber when it is short.
- Any notes the scanner read off the invoice (handwritten instructions, "SEND
  INDIVIDUALLY", and so on).

### Actions on an order

| Action | What it does |
|---|---|
| **Wrap** | Marks the order wrapped. See the warning below. |
| **Send out** | Archives the order and removes it from the app. Only on wrapped orders. |
| **Unwrap** | Wrapped → in progress. Allocations stay put; nothing moves. |
| **Edit** | Change customer, invoice, notes, lines and quantities. In-progress orders only. |
| **Delete** | Removes the order and **returns all its allocated boxes to live stock**. Refused on sent-out orders. |
| **Allocate** (per line) | Takes boxes from live stock for that line. Confirms first. |
| **Manufacture** (per line) | Records a batch and fills this line. Confirms first. |

### ⚠ What "Wrap" really does

This is the single most important rule in the app, and the one most likely to
cause a confused question.

When you wrap an order, any line that is still short is filled — first from live
stock, and then, **if there still isn't enough, the remainder is recorded as
manufactured today**.

The reasoning: if a pallet physically went out of the door complete, those boxes
existed. Somebody made them and didn't record it. Wrapping infers the
manufacturing rather than letting the books show a pallet that shipped goods
which never existed.

**So: do not wrap an order that isn't actually filled.** Doing so invents
production in the manufacturing figures. If the pallet is genuinely short, leave
it in progress.

These inferred records appear in Reports alongside manually-recorded runs.

### Editing an order

Change quantities and lines freely while in progress. The app rebalances stock
as you go:

- **Reducing** an allocation returns those boxes to live stock.
- **Increasing** one takes from live stock, up to what is there. If there isn't
  enough, it allocates what it can and tells you what it couldn't cover.
- **Removing** a line returns its boxes to stock.

### Errors you may see on orders

| Message | Meaning |
|---|---|
| "This order was wrapped or sent out by someone else. The list has been refreshed." | Somebody else acted on it first. Reload and look again. |
| "This order no longer exists." | It was deleted or sent out. |
| "Customer name is required." | Fill in the customer. |
| "An order needs at least one product. Use Delete to remove the whole order." | You removed every line. |
| "That product + size is already on the order." | Change the existing line's quantity instead of adding a second one. |
| "A line has an invalid product, size, or quantity." | A line is missing a product, or the quantity is zero or negative. |
| "Nothing left in live stock for this product." | Quick allocate found no stock. Manufacture instead. |
| "This line is already fully allocated." | Nothing to do. |

---

## 8. Empty bottles

Customers sometimes order **bare bottles** rather than filled product. The
scanner writes these as the product name followed by **" Empty"** — for example
`Neutral Floor Wash Empty`.

Empty lines behave differently on purpose:

- The quantity counts **bottles, not boxes**.
- They are **never held in live stock** and **never manufactured**.
- They are written **already fully allocated**, so they never appear on the To
  manufacture list and never block a wrap.
- They contribute **no weight** to a pallet.
- Deleting an order does not return them to stock — they were never boxes.

If someone asks why an empty line shows as complete when they haven't picked
those bottles yet: that is by design. The app does not track bottle stock at
all, so it has nothing to check against.

---

## 9. Scanning an order

**Orders → Scan an order.**

1. Choose **Take photo**, **Upload**, or **Manual order** (which opens a blank
   form on the same screen).
2. Choose whether to **allocate** — yes takes stock for the order immediately,
   no records the order without touching stock.
3. Submit. An AI reads the invoice photo and returns customer, invoice number,
   notes and product lines.
4. **Review the result.** This step is not optional.

### The review screen

Each line is collapsible: closed shows product, size and quantity; open shows the
full editor. Lines the app could not match are **open by default and flagged**.

- Products are matched by exact name against the catalogue. Anything unmatched
  shows **Unknown product: "…"** and must be resolved by hand before you can
  submit.
- Size is a row of pills; quantity is editable; there is an **Empty** toggle.
- You can add and remove lines.

**Nothing is created until you submit.** The photo survives corrections, so
fixing a line does not mean re-photographing.

### Scanning errors

| Message | Meaning and what to do |
|---|---|
| "That photo is in a format the scanner can't read (iPhone HEIC, most likely)." | The phone saved a HEIC. Change the camera to "Most Compatible", or take a screenshot of the photo and upload that. |
| "Couldn't reach the scanner." | Network. The photo is still on screen — retry. |
| "The scanner couldn't process that image." | Usually a poor photo: blurred, angled, or badly lit. Retake it flat and well-lit, or use Manual order. |
| "The scanner returned something unexpected." | The AI replied in a shape the app couldn't read. Retry once, then enter manually. |
| "Scanning isn't configured." | A setup problem, not a user problem. Escalate — retrying will not help. |

**Photo advice worth giving:** flat on a bench, whole invoice in frame, no
shadow across it, portrait. Most failures are photo quality.

---

## 10. Manufacturing

### To manufacture

The list of what needs making: every product+size short across all in-progress
orders, minus what is already in live stock. It is **calculated, not stored** —
it updates itself as orders and stock change, and cannot drift.

- Tabs: **All**, **Drums** (10L and 20L), **Bottles** (everything else). Drums
  are filled one at a time; smaller sizes are filled and boxed. Different jobs,
  hence the split.
- Each row shows outstanding, in stock, how many orders are waiting, and a
  **make N** badge.
- Opening a row lists the waiting orders **oldest first**, each with what it is
  short and its own Manufacture button.
- **Quick manufacture N** records the whole batch and fills the waiting orders
  oldest first.

### Record manufacturing

**Manufacturing → Record manufacturing.** Choose product, size and quantity
vertically; the product dropdown is searchable. Optionally tick which waiting
orders the batch should fill.

### ⚠ The whole-order rule

**Orders are filled completely or not at all.** A batch will not part-fill an
order.

If you make 10 boxes and the oldest order needs 12, that order gets **nothing**
and the batch moves to the next order that fits entirely. Anything left over goes
to live stock.

The reason: a part-filled pallet cannot ship, so half-filling two orders leaves
two pallets stuck instead of one moving.

If someone asks "why didn't my batch go to the oldest order" — this is why.

### Manufacturing errors

| Message | Meaning |
|---|---|
| "…was wrapped or sent out by someone else — its stock is no longer needed." | Somebody dealt with it while you had the screen open. Refreshed; try again. |
| "…no longer includes this product." | The order was edited. |
| "…has already been filled by someone else." | Nothing to do. |
| "…now needs more than this batch can cover." | The quantity went up. Make more, or pick a different order. |
| "Enter a quantity of at least 1." | Quantity is blank or zero. |
| "That product isn't available in that size any more." | The product or size was retired in the catalogue. |

---

## 11. Live stock

**Warehouse → Live stock.** Finished boxes on the shelf.

- Search by product name.
- Toggle **By product** / **By size**.
- All groups start **closed**. Tap to open.
- Tap a figure to correct it. A count change asks for a **reason** and is
  recorded permanently against the person who made it.

Stock moves by itself in five situations, and it is worth being able to explain
which: allocating to an order (down), wrapping an order (down), manufacturing
above what orders needed (up), deleting an order (up, returned), and editing an
order's quantities (either way).

Live stock is **never** touched by scanning an order with allocate set to *no*,
and never by empty-bottle lines.

---

## 12. Shifts and hours

**Warehouse → Shifts.** Everyone logs their own hours.

- **Log hours** is at the top: date, time in, time out.
- The page opens on the **current pay week — Thursday to Wednesday**.
- Arrows at the bottom move between weeks.
- **Last 30 days** shows a running total.

### Two things people get wrong

1. **The pay week starts Thursday.** Someone looking on a Monday sees a week
   that began the previous Thursday. That is correct.
2. **The page opens on this week only.** Earlier weeks are behind the ‹ arrow.
   If somebody says "my hours are missing", check the **Last 30 days** total
   first — if that shows hours, nothing is missing, they are just looking at a
   quiet week.

### Rules

- You can only log and edit **your own** shifts.
- One entry per person per day. Logging the same day again **replaces** the
  earlier entry rather than adding to it.
- **Time out must be after time in.** Overnight shifts are not supported, and a
  finish time earlier than the start is rejected outright. If someone worked
  until 5:30pm, that is `17:30`, not `05:30` — this is the single most common
  entry mistake.
- Admins and owners see everybody's hours in **Reports → Timesheets**.

---

## 13. Kestrel Home

**Warehouse → Kestrel Home.** A separate company sharing the same staff.

It is deliberately much simpler than the main app:

- Products have **no sizes**.
- There is **no stock** and there are **no orders**.
- You record product and quantity, and that is all.

There is a date-range view with a total, and **Export CSV**.

Kestrel Home figures never mix with Kestrel Clean figures anywhere.

---

## 14. Reports — admin and owner only

**Office → Reports.** Two views.

**Manufacturing (Made)** — a product × size grid of what was made. Move by day,
week or month; see a day total; **Download xlsx**. Includes both manually
recorded runs and the runs inferred by wrapping short orders (§7).

**Timesheets** — everybody's hours by week or month, with an export for payroll.

---

## 15. Admin settings — admin and owner only

**Office → Admin settings.** Three tabs: **Users**, **Kestrel Clean**, **Kestrel
Magic**.

### Users

- **Create user** — name, PIN, role.
- Each person's **PIN is visible** to admins and owners (tap Show). This is
  deliberate: someone who forgets their PIN on the floor needs it back in
  seconds, and the alternative was a reset flow nobody would use.
- **Deactivate / Reactivate.** Deactivating is the correct way to remove
  someone — it preserves their history. Nothing is ever deleted.

### Roles

| Role | Can do |
|---|---|
| **Employee** | Everything on the floor: orders, scanning, manufacturing, stock, own hours. No Office section. |
| **Admin** | All of the above, plus Reports, the product catalogue, and user management. Can create and promote **admins**. |
| **Owner** | All of the above, plus creating and promoting **owners**. |

Rules the app enforces: **only owners can make owners**; an admin cannot change
another admin's or an owner's role; and **the last remaining owner cannot be
demoted or deactivated**, so the app can never be locked out of itself.

### Product catalogue

Per company. Add and edit products, set which sizes each comes in, and set the
label colour used throughout the app.

Products are **deactivated, never deleted**, so historical orders and
manufacturing keep their names. A product cannot be deactivated while it has
stock or sits on an active order.

---

## 16. Settings — everyone

**Appearance** — light/dark toggle. Follows the phone by default.
**Change your PIN** — needs your current PIN. New PIN must be 4 digits and not
already in use.

---

## 17. Troubleshooting

**"The app is stuck on the loading screen."**
Close it fully and reopen. If it persists, check the connection — the app waits
about 8 seconds for the server before falling back to the PIN screen.

**"It says my PIN is wrong but I know it isn't."**
Read the message carefully. "Too many attempts" is not "Incorrect PIN" — see §4.
If it really says Incorrect PIN, an admin can look the PIN up in Admin settings.

**"My hours are missing."**
Almost always the current-week view. See §12.

**"Stock doesn't match the shelf."**
Correct it on the Live stock page with a reason. The most common cause of a real
discrepancy is an order wrapped while short (§7), which fills lines from stock.

**"An order vanished."**
It was sent out or deleted. Sent-out orders leave the app permanently by design.

**"Two people did the same thing at once."**
The app is safe against this — whoever was second gets a message saying so and
the screen refreshes. Nothing is double-counted. Just look again.

**"Numbers look wrong on my screen but right on someone else's."**
Orders and stock update live. Pull to refresh or reopen the page.

---

## 18. What the app does not do

State these plainly rather than improvising.

- **No sales features.** The Sales page is an empty placeholder.
- **No bottle-level stock.** Only boxes of finished product. Empty bottles are
  not tracked at all (§8).
- **No sent-out order history in the app.** Archived for analysis, not visible
  anywhere in the interface.
- **No overnight shifts.**
- **No part-filling of orders when manufacturing** (§10).
- **No customer or pricing records.** Customer names are free text off the
  invoice; there is no customer list.
- **No product "Client" grouping** (PFD / TAG / Ridgeway ). Discussed, not built.
- **No stock history before 31 July 2026.** The movement log starts then.
- **No Kestrel Clean manufacturing history before mid-October 2025**, and
  **none at all for February–April 2026** — those weekly sheets do not exist.
  The same gap applies to timesheets.
- **No offline use.** The app needs a connection.
- **No notifications, emails or printing.**

---

## 19. Notes for the assistant

- **Boxes, always.** If someone says "bottles", check whether they mean boxes.
  The only place bottles are counted is empty-bottle order lines.
- **Don't guess at numbers.** You cannot see the database. Tell people where to
  look instead of estimating.
- **Two rules cause most confusion**, and both are deliberate: wrapping a short
  order records the shortfall as manufactured (§7), and a batch fills whole
  orders or none (§10). Explain the reason, not just the rule — both make sense
  once heard.
- **Concurrency messages are not errors.** "Somebody else did this first" means
  the app protected the data. Reassure and move on.
- **Never advise anyone to work around a limit** — don't suggest wrapping a
  short order to clear a list, or logging someone else's hours.
- **Escalate rather than improvise** for: a PIN nobody can recover, stock that is
  wrong in a way a recount can't explain, a scan that fails repeatedly on a good
  photo, or anything about deployment, keys or the database.
