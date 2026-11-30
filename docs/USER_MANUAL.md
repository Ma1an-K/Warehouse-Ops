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
manufacturer. It tracks five things:

1. **Orders** — what customers have asked for, and how much of it is ready.
2. **Freight** — getting wrapped orders priced, booked, out of the door and
   delivered.
3. **Live stock** — finished goods on the shelf, counted in boxes.
4. **Manufacturing** — what was made, on what day.
5. **Shifts** — who worked, and for how long.

Admins and owners also get a **Sales** dashboard built from the same orders.

It runs in a phone browser and can be installed to the home screen. It is used
on the warehouse floor, standing up, often one-handed.

There is a second, much smaller company inside the app called **Kestrel Home**,
which shares the staff and the building but nothing else. See §14.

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
| **Empty / empties** | Bare bottles, not filled product. See §9. |
| **Pay week** | **Thursday to Wednesday.** Not Monday-to-Sunday. This trips people up. |
| **Wrapped** | Packed and ready to go, waiting for freight to be booked. |
| **No pallet** | A wrapped order going as loose cartons (courier or one of our staff), not on a pallet. Never measured or quoted. |
| **Measured** | A wrapped pallet order whose pallets all have their type, length, width and height. Freight can only be quoted once an order is measured. |
| **Booked** | The pickup is arranged, with a freight company or our own driver, and the order is waiting to leave. |
| **Freight company** | Who the pickup is booked through: Freight broker 1, Freight broker 2, Freight broker 3, Post, Our driver, or Other. |
| **Carrier** | The trucking company that actually collects, chosen within a freight company (for example Carrier A through Freight broker 1). |
| **Our driver** | One of our own staff delivering the order. Who exactly is not recorded. |
| **Sent out** | Picked up and gone. The order leaves the working lists and is followed on Out for delivery. |
| **Delivered** | A sent-out order that has reached the customer, as the carrier's tracking says or as the office marks it. |
| **Consignment** | A booking as Freight broker 1 records it, with its own number (MS…). |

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

Admins and owners can see and reset other people's PINs — see §17.

---

## 5. Getting around

The sidebar opens from the top-left. The top bar stays visible while scrolling,
so navigation is always one tap away.

| Group | Page | Who can see it |
|---|---|---|
| Today | Dashboard | everyone |
| Orders | Orders | everyone |
| Orders | Freight | everyone |
| Orders | Scan an order | everyone |
| Manufacturing | To manufacture | everyone |
| Manufacturing | Record manufacturing | everyone |
| Manufacturing | Manufacturing log | everyone |
| Warehouse | Live stock | everyone |
| Warehouse | Shifts | everyone |
| Warehouse | Kestrel Home | everyone |
| Office | Reports | **admin / owner only** |
| Office | Sales | **admin / owner only** |
| Office | Admin settings | **admin / owner only** |

Employees do not see the Office group at all. If an employee somehow reaches one
of those addresses, they are sent back to the Dashboard.

**Settings** (theme, change PIN) is available to everyone and is not in the Office
group.

The **Freight** menu item carries a count of orders wrapped and waiting for
freight to be booked.

---

## 6. The Dashboard

The home screen. Everything on it is a live count, not a snapshot.

- **Products to manufacture** — every product+size short across all open orders,
  with how many boxes to make. Green edge when there is work, grey when there
  isn't. Opens the full To manufacture page.
- **Scan an order** / **Record manufacturing** — the two most-used actions.
- **Orders in progress** — orders awaiting wrapping, showing `done/total` lines
  each. Amber edge when there are any.
- **Wrapped** and **Booked** — orders waiting for freight, and orders booked
  and waiting on the truck. Their cards open the Freight page.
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
    IN PROGRESS  ←──── move back ─────┐
          ↓ Done (wrap)               │
       WRAPPED  ──────────────────────┤
          ↓ booked                    │
       BOOKED   ── move back anyway ──┘  (leaves a Rebook warning)
          ↓ sent out
   OUT FOR DELIVERY  →  DELIVERED
```

**In progress** — being picked and filled. Editable.
**Wrapped** — packed, on a pallet or as loose cartons, waiting for freight to be
booked. Not editable; move it back first.
**Booked** — the pickup is arranged; waiting on the truck.
**Sent out** — gone. The order leaves the Orders and Freight lists for good and
is kept for analysis and the Sales page. It cannot be brought back. Pallet
orders are then followed on **Out for delivery** until they are delivered (§8).

The **Orders** page has two tabs: **In progress**, and **Wrapped**, which shows
wrapped and booked orders together, oldest first. Quoting, booking and sending
out happen on the **Freight** page (§8).

### What an order card shows

- Customer name and invoice number, and the customer's PO when there is one.
- A status badge: **Ready to wrap**, **N short**, **Wrapped · N kg** or
  **Booked · N kg**.
- A progress bar of lines filled.
- Each line as `allocated/needed`, **colour-coded**: green when the line is
  full, amber when it is short.
- Any notes the scanner read off the invoice (handwritten instructions, "SEND
  INDIVIDUALLY", and so on).
- On wrapped orders: **No pallet**, **Measured · N pallets** or **Not
  measured**. On booked ones, who is collecting — for example
  "Booked · Freight broker 1 · Carrier A".

### Actions on an order

| Action | What it does |
|---|---|
| **Done** | Wraps the order. It asks **On a pallet?** — *Yes, on a pallet* lets you measure the pallets now or **Measure later**; *No, not on a pallet* wraps it as No pallet. See the warning below. |
| **Measure pallets** | On a wrapped pallet order: each pallet's type (plain or chep), length, width and height. Measuring a No pallet order puts it back on a pallet. |
| **Move back to in progress** | Wrapped → in progress. Allocations stay put; nothing moves. On a **booked** order it warns first — see *Moving a booked order back* in §8. |
| **Edit** | Change customer, invoice, customer PO, delivery address, notes, lines and quantities. In-progress orders only. |
| **Delete** | Removes the order and **returns all its allocated boxes to live stock**. Works at any stage before it is sent out. |
| **Allocate** (per line) | Takes boxes from live stock for that line. Confirms first. |
| **Manufacture** (per line) | Records a batch and fills this line. Confirms first. |

### ⚠ What "Done" (wrapping) really does

This is the single most important rule in the app, and the one most likely to
cause a confused question.

When you press **Done** on an order, any line that is still short is filled — first from live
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
- The **delivery address** and **customer PO** read off the invoice can be
  corrected here. Freight uses both: the address to price the delivery, the PO as
  a booking reference and as one of the keys the booking sync matches on.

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
| "Couldn't wrap the order. Try again." | The wrap didn't save — usually the connection. Nothing changed; try again. |

---

## 8. Freight

**Orders → Freight.** Everything between an order being wrapped and it reaching
the customer. Three tabs:

- **Wrapped** — wrapped orders waiting for freight to be booked, oldest first.
- **Booked** — booked and waiting on the truck.
- **Out for delivery** — sent-out pallet orders until they are delivered.

The search box finds orders by customer or invoice; on Out for delivery it
searches the consignment number too.

### Quoting

**Quote freight** opens on a wrapped order once it is **Measured**. A No pallet
order is never quoted, and an order still to measure says *Measure the pallets
first*.

1. **Deliver to.** Pick the customer from Freight broker 1's address book, or
   type a suburb for a one-off. The delivery address read off the invoice is
   filled in for you: if it matches an address-book entry it says so; if it
   doesn't, it is priced to its suburb with a warning to check. The customer's
   last destination is offered again next time.
2. **Pallets.** The weight of the items on the order is worked out from its
   boxes (§3). Each pallet adds its empty-pallet weight on top.
3. **Pick-up.** Defaults to 09:00 on the next working day. Both brokers price
   and date the delivery from it, so changing it clears the prices.
4. **Extras** — Tail-lift, Residential delivery, Hand unload, Crane truck,
   Authority to leave. *Residential delivery* keeps only the carriers that
   deliver to homes. A broker whose prices leave an extra out says so on its
   card ("Doesn't price: Crane truck").
5. **For the booking** — item description, reference, and Freight broker 1's
   second reference (which starts as the customer PO). **Special instructions**
   are saved with the order for whoever books it; they don't change the price.
6. **Get quotes.** Each broker shows its three cheapest services, headed "from
   $…". Open a card for each service's carrier, business days, expected
   delivery date, and the price before GST, the GST, and the total.

Prices are not saved. What is saved is the destination, the pallets, the extras,
the booking details and the instructions, so the form reopens as it was left.

### Drafts and jobs

From a quote you can make the booking itself without leaving the app:

- **Create Freight broker 1 draft** — makes a pending consignment at Freight
  broker 1. Only for an address-book destination.
- **Create Freight broker 2 job** — makes a pending job at Freight broker 2.
  Needs a street address, so again only for an address-book destination.

Each asks for a second, confirming press. **Nothing is charged and no carrier is
told** until somebody converts the draft or despatches the job on that broker's
own website. The draft or job number is kept on the order, and the app warns
before a second one of the same kind is made.

### Booking

**Booked** on a wrapped order records who is collecting: the **freight company**
and, if known, the **carrier**. The popup starts from what the app already
knows — a consignment the booking sync found, otherwise the newer of a draft or
job made from a quote. Our driver keeps no carrier.

**Booked from the notes.** A No pallet order whose notes name one of the team
with "taking", "dropping" or "delivering" ("Joe taking this Friday") books itself
to **Our driver** the moment it is wrapped. It is tagged **Auto** with an
**Undo**, which puts it back to Wrapped; its notes never book it again.

### The booking sync

The app checks Freight broker 1 for consignments every few minutes in business
hours (6am to 8pm, Monday to Friday, Melbourne time) and matches each to an order:

- **Exact keys**: the draft number, the customer PO, the invoice number.
- **Checks**: weight (goods plus pallets), pallet count, destination, and the
  customer's name on the consignment.

When the match is certain the sync acts on its own — it books the order, or
books and sends it out if the consignment has already been picked up — and the
card says so: *"Booked automatically from Freight broker 1 MS… · draft ✓ ·
weight ✓"*.

When it isn't certain, the order gets a mark instead: *"Found in Freight broker
1: MS…, Wingfield SA, 1 pallet 141 kg"*, with what agreed and what didn't. The
answers are **It's this order**, **Not it** (that order is never offered for it
again), and **Or one of these** for other likely orders. Consignments nobody
could match are listed under **In Freight broker 1, not matched**, each with
**Attach to an order** and **Dismiss**.

The top of the Wrapped tab says when Freight broker 1 was last checked.
**Check now** runs a check straight away and says what it found. Inside business
hours, a check that hasn't succeeded for 30 minutes is shown as a warning.

### Moving a booked order back

- **Move back to wrapped** un-books it **in the app only**.
- **Move back to in progress** on a booked order asks first; **Move back anyway**
  leaves a red **Rebook warning** on the card — *"Was booked with Freight broker
  1 · Carrier B, cancel and rebook"* — until somebody answers **I've cancelled
  it** or **Ignore**. Booking it again clears it.

**Neither cancels anything with the freight company.** The truck is still
coming until somebody cancels the booking on the broker's own website. That is
what the Rebook warning is for.

### Sending out and Out for delivery

**Sent out** on a booked order completes it. It asks first, and **cannot be
undone**.

Pallet orders then appear on **Out for delivery**: freight company, carrier,
consignment number, when it was picked up, and the carrier's latest tracking
status where the sync has one (shipments with another freight company say **No
tracking**). A status filter narrows the tab to one carrier status. A shipment
still out a week after pickup is flagged as late.

A shipment becomes **Delivered** when the carrier's tracking says it was, or
when somebody presses **Delivered**. Delivered shipments drop off the tab after
three days. No pallet orders are never tracked and don't appear here.

### Wrapped alerts

Admins can switch on **Wrapped alerts** for any person in **Admin settings →
Users**. That person then sees a notice, on whatever page they are on, when
somebody else wraps an order — naming the customer and invoice. Tapping it opens
the Freight page at that order. Nobody is alerted about an order they wrapped
themselves.

### Freight errors

| Message | Meaning |
|---|---|
| "Measure the pallets first" | Quoting needs every pallet's type and sizes. |
| "Fill in every pallet's size and weight." | A pallet row is incomplete. |
| "Couldn't reach Freight broker N. Try again." | That broker didn't answer. The other broker's prices still show. |
| "Freight broker N prices aren't set up yet." | A setup problem, not a user problem. Escalate. |
| "…didn't confirm the draft/job, so it may or may not have been made." | The request went out but no answer came back. **Check the broker's website before trying again**, or there may be two. |
| "Couldn't book. Try again." / "Couldn't save. Try again." | The change didn't save — usually the connection. |
| "That consignment was cancelled in Freight broker 1." | It can't be matched to an order any more. |
| "Your session has ended. Sign in again." | Sign in and retry. |

---

## 9. Empty bottles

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

## 10. Scanning an order

**Orders → Scan an order.**

1. Choose **Take photo**, **Upload**, or **Manual order** (which opens a blank
   form on the same screen).
2. Choose whether to **allocate** — yes takes stock for the order immediately,
   no records the order without touching stock.
3. Submit. An AI reads the invoice photo and returns customer, invoice number,
   notes, product lines, the **delivery (Ship To) address** and the **customer
   PO** ("Purchase Order No.").
4. **Review the result.** This step is not optional.

### The review screen

Each line is collapsible: closed shows product, size and quantity; open shows the
full editor. Lines the app could not match are **open by default and flagged**.

- Products are matched by exact name against the catalogue. Anything unmatched
  shows **Unknown product: "…"** and must be resolved by hand before you can
  submit.
- Size is a row of pills; quantity is editable; there is an **Empty** toggle.
- You can add and remove lines.
- The delivery address is shown for checking. If the scan didn't read one it
  says so, and one can be typed in — or **Use the invoice address**. The PO can
  be corrected or left blank.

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

## 11. Manufacturing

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

### Manufacturing log

**Manufacturing → Manufacturing log.** Every run recorded on a day, newest at
the top, with the time and who recorded it. Step back a day at a time.

- Rows marked **from wrap** were not typed in by anyone — they are boxes an
  order was wrapped short of, recorded as made (§7). They cannot be edited here;
  move the order back to in progress and change it there.
- Any other row has an **Edit** button. Change the box count and **Save**, or
  **Delete this run** altogether (it asks first).
- **The difference moves through live stock.** Shrinking 20 to 2 takes 18 boxes
  out of stock; growing 5 to 8 puts 3 in. Deleting takes the whole run out. Each
  is recorded in stock history as a correction against the person who made it.
- If the boxes have already gone onto orders, the edit is refused: the run
  cannot shrink below what is still on the shelf. Free the boxes from their
  orders first, then edit again.

### Manufacturing errors

| Message | Meaning |
|---|---|
| "…was wrapped or sent out by someone else — its stock is no longer needed." | Somebody dealt with it while you had the screen open. Refreshed; try again. |
| "…no longer includes this product." | The order was edited. |
| "…has already been filled by someone else." | Nothing to do. |
| "…now needs more than this batch can cover." | The quantity went up. Make more, or pick a different order. |
| "Enter a quantity of at least 1." | Quantity is blank or zero. |
| "That product isn't available in that size any more." | The product or size was retired in the catalogue. |
| "Enter a quantity of at least 1, or delete the run." | Editing a run to zero — use Delete instead. |
| "This run has already been removed." | Somebody else deleted it first. |

---

## 12. Live stock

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

### Stock check

**Live stock → Stock check.** The weekly walk of the shelf, row by row in shelf
order, grouped by size. Each row shows what the app thinks is there.

- **Correct** — the shelf matches. **Undo** takes a Correct back.
- **Incorrect** — offers the two fixes, and saves nothing until one is chosen:
  - **Set the number** to what is really there. This is a stock correction like
    any other, recorded against the person.
  - **Record a manufacture** — the extra boxes were made but never recorded.
    This is a real manufacturing run (it shows in Reports and the log).
  A row with a fix on it can't be unchecked; its fix has already changed stock.
- The first answer starts the check. **There is one check at a time, shared by
  every phone**, so two people can split the shelf between them.
- **Finish check** records it, including the rows nobody got to (it says how
  many and asks first). **Discard** throws the check away — but stock numbers
  already changed by its fixes **stay changed**.
- **Past checks** lists finished checks: who, when, what was fixed, and what was
  left unchecked.

If a row says the number has changed, somebody moved that stock while the
screen was open; it refreshes with the new figure — count again.

---

## 13. Shifts and hours

**Warehouse → Shifts.** Everyone logs their own hours.

- **Log hours** is at the top: date, time in, time out, and an optional
  **note** ("Left early - appointment") that is carried through to the payroll
  export.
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

## 14. Kestrel Home

**Warehouse → Kestrel Home.** A separate company sharing the same staff.

It is deliberately much simpler than the main app:

- Products have **no sizes**.
- There is **no stock** and there are **no orders**.
- You record product and quantity, and that is all.

There is a date-range view with a total, and **Export CSV**.

Kestrel Home figures never mix with Kestrel Clean figures anywhere.

---

## 15. Reports — admin and owner only

**Office → Reports.** Two views.

**Manufacturing (Made)** — a product × size grid of what was made. Move by day,
week or month; see a day total; **Download xlsx**, or **Print** the sheet on one
landscape page. Includes both manually
recorded runs and the runs inferred by wrapping short orders (§7).

**Timesheets** — everybody's hours by week or month, with any notes, and an
export for payroll.

---

## 16. Sales — admin and owner only

**Office → Sales.** What customers have ordered, in boxes. There are **no dollar
figures**: orders carry no prices.

- **Range**: 1, 3, 6, 9 or 12 months, or custom dates. Every figure is compared
  with the same length of time just before it.
- **Filters**: one product, one size, or both. Every title and count says when a
  filter is on.
- Orders are counted by the **day they were placed**, and include orders not yet
  sent out. Empty-bottle lines are not boxes and are never counted as boxes; an
  order of empty bottles alone is not counted as an order.

Three sections:

- **Overview** — a headline of what changed, then key figures (orders placed,
  boxes ordered, boxes per order, active clients) and orders over time.
- **Clients** — how much the biggest clients order, who changed most against the
  period before, **clients due a reorder** (past their usual gap between orders,
  most overdue first), each client's ordering rhythm, and a client detail view.
- **Orders** — every order in the range, sortable, with **Download CSV**.

---

## 17. Admin settings — admin and owner only

**Office → Admin settings.** Three tabs: **Users**, **Kestrel Clean**, **Kestrel
Home**.

### Users

- **Create user** — name, PIN, role.
- Each person's **PIN is visible** to admins and owners (tap Show). This is
  deliberate: someone who forgets their PIN on the floor needs it back in
  seconds, and the alternative was a reset flow nobody would use.
- **Deactivate / Reactivate.** Deactivating is the correct way to remove
  someone — it preserves their history. Nothing is ever deleted.
- **Wrapped alerts** — a switch per person: whether they are told when somebody
  else wraps an order (§8).

### Roles

| Role | Can do |
|---|---|
| **Employee** | Everything on the floor: orders, scanning, manufacturing, stock, own hours. No Office section. |
| **Admin** | All of the above, plus Reports, Sales, the product catalogue, and user management. Can create and promote **admins**. |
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

## 18. Settings — everyone

**Appearance** — light/dark toggle. Follows the phone by default.
**Change your PIN** — needs your current PIN. New PIN must be 4 digits and not
already in use.

---

## 19. Troubleshooting

**"The app is stuck on the loading screen."**
Close it fully and reopen. If it persists, check the connection — the app waits
about 8 seconds for the server before falling back to the PIN screen.

**"It says my PIN is wrong but I know it isn't."**
Read the message carefully. "Too many attempts" is not "Incorrect PIN" — see §4.
If it really says Incorrect PIN, an admin can look the PIN up in Admin settings.

**"My hours are missing."**
Almost always the current-week view. See §13.

**"Stock doesn't match the shelf."**
Correct it on the Live stock page with a reason, or do it as part of the weekly
**Stock check** (§12). The most common cause of a real
discrepancy is an order wrapped while short (§7), which fills lines from stock.

**"An order vanished."**
Check the other places it can be first: a wrapped or booked order is on the
**Wrapped** tab of Orders and on the **Freight** page, not under In progress. A
sent-out pallet order is on **Out for delivery** until a few days after it is
delivered. Otherwise it was sent out or deleted — sent-out orders leave the
working lists permanently by design.

**"An order booked itself."**
Either the booking sync matched it to a Freight broker 1 consignment (the card
says which, and why), or it is a No pallet order whose notes named one of the
team taking it (tagged **Auto**, with an **Undo**). See §8.

**"I moved a booked order back but the truck still came."**
Moving an order back never cancels the booking with the freight company. It
has to be cancelled on the broker's website — that is what the Rebook warning
reminds you to do (§8).

**"Freight broker 1 hasn't been checked for a while."**
Press **Check now**. If it keeps failing, escalate — it is a connection or setup
problem, and bookings can still be made by hand in the meantime.

**"Two people did the same thing at once."**
The app is safe against this — whoever was second gets a message saying so and
the screen refreshes. Nothing is double-counted. Just look again.

**"Numbers look wrong on my screen but right on someone else's."**
Orders and stock update live. Pull to refresh or reopen the page.

---

## 20. What the app does not do

State these plainly rather than improvising.

- **No prices anywhere except freight quotes.** Orders, sales and stock carry
  no dollar figures. Freight quotes themselves are not saved.
- **No bottle-level stock.** Only boxes of finished product. Empty bottles are
  not tracked at all (§9).
- **No sent-out order history in the order lists.** Sent-out orders feed the
  Sales page and Out for delivery, but can't be reopened or edited.
- **No overnight shifts.**
- **No part-filling of orders when manufacturing** (§11).
- **No customer or pricing records.** Customer names are free text off the
  invoice; there is no customer list.
- **No cancelling bookings with a freight company.** Drafts and jobs can be
  created from the app; cancelling, converting and despatching happen on the
  broker's own website.
- **No tracking for No pallet orders**, or for freight companies other than
  Freight broker 1.
- **No record of which driver** took an Our driver delivery.
- **No offline use.** The app needs a connection.
- **No push notifications or emails.** Wrapped alerts appear inside the app
  only, to people who have them switched on.

---

## 21. Notes for the assistant

- **Boxes, always.** If someone says "bottles", check whether they mean boxes.
  The only place bottles are counted is empty-bottle order lines.
- **Don't guess at numbers.** You cannot see the database. Tell people where to
  look instead of estimating.
- **Two rules cause most confusion**, and both are deliberate: wrapping a short
  order records the shortfall as manufactured (§7), and a batch fills whole
  orders or none (§11). Explain the reason, not just the rule — both make sense
  once heard.
- **Moving a booked order back cancels nothing.** Whenever someone moves a
  booked order back, make sure they know the booking still has to be cancelled
  with the freight company (§8).
- **Drafts and jobs cost nothing** until they are converted or despatched on
  the broker's website. If a create "may or may not have been made", tell them
  to look on the website before trying again.
- **Concurrency messages are not errors.** "Somebody else did this first" means
  the app protected the data. Reassure and move on.
- **Never advise anyone to work around a limit** — don't suggest wrapping a
  short order to clear a list, or logging someone else's hours.
- **Escalate rather than improvise** for: a PIN nobody can recover, stock that is
  wrong in a way a recount can't explain, a scan that fails repeatedly on a good
  photo, or anything about deployment, keys or the database.
