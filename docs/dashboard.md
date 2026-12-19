# Rastaa — Dashboard Design

> Scope: the logged-in dashboard. Uses the same style as `design.md` (landing page).

---

## 1. The idea

After login, the **map is the dashboard**. A clean, minimal, light map fills the screen, and everything happens on top of it: live requests and trips show as arrows, routes as dashed lines, and panels slide in over the map so it never disappears.

One dashboard for everyone. A **mode toggle** at the top switches between:
- **Need a ride**: see people already going your way (drivers with seats).
- **I'm going**: see people who need a ride along your route (rider requests).

---

## 2. Visual style (carried from landing)

| Token | Value | Use |
|---|---|---|
| `--white` | `#FFFFFF` | Panels, background |
| `--paper` | `#F4F4F2` | Map land colour, card fills |
| `--ink` | `#0A0A0A` | Text, outlines, routes |
| `--lime` | `#B8E600` *(confirm hex)* | You, active states, matches, primary buttons |
| `--grey` | `#9A9A9A` | Secondary text, inactive arrows |
| `--alert` | `#FF4D2E` | Errors, report/block only |

- **Cards**: white, 1.5px black outline, 14px radius, folder tab on top where it helps (ride cards, request cards).
- **Typography**: same as landing. Heavy grotesk for headings, Inter/Geist for body, mono for tags (`8:15 · 2 SEATS · BIKE`).
- **Cursor**: the lime location arrow from the landing page stays on the dashboard (desktop only), but calmer. No pull physics on panels, only on the map.

---

## 3. Layout (desktop)

```
┌──────────────────────────────────────────────────────────────────┐
│ RASTAA   [ Need a ride | I'm going ]     ⌕ search     🔔   (avatar)│  ← top bar
├────┬─────────────────────────────────────────────────────────────┤
│ ◎  │                                                             │
│ ▤  │                        L I V E   M A P                      │
│ ↻  │                                                             │
│ ☺  │   ┌───────────────────┐                ┌──────────────────┐ │
│    │   │ GOING YOUR WAY  6 │                │ slide-in panel   │ │
│    │   │ ▸ match card      │                │ (details / chat) │ │
│    │   │ ▸ match card      │                │                  │ │
│    │   └───────────────────┘                └──────────────────┘ │
│    │                                        [ + Post a request ] │
└────┴─────────────────────────────────────────────────────────────┘
```

- **Top bar**: wordmark · mode toggle (centre) · place search · notifications bell · avatar menu.
- **Left rail** (icons + tooltip): `Map` (home) · `My rides` · `Ride again` · `Profile`.
- **Matches panel** (floating, bottom-left): count + scrollable list of match cards. Collapsible.
- **Right slide-in panel**: opens for ride details, connect, and chat. Map stays visible behind it.
- **Primary button** (bottom-right, lime): `+ Post a request` in *Need a ride* mode, `+ Post a trip` in *I'm going* mode. Opens the step-by-step popup.

---

## 4. The live map

### Map base
- Light, low-detail style: off-white land, white roads, grey labels, very few POIs. (e.g. CARTO Positron tiles or a custom MapLibre style.)
- No real place names are hardcoded anywhere in the UI. All places come from the user's own input.

### What's on the map
| Element | Look | Meaning |
|---|---|---|
| **You** | Lime arrow, black outline, pulse ring | Your location / your start point |
| **Your active request/trip** | Lime dashed line from start to end, lime pin at end | What you posted |
| **Drivers** (seen in *Need a ride*) | Black filled arrow + tiny bike/car icon + seats badge | Someone going, with free seats |
| **Riders** (seen in *I'm going*) | White arrow with black outline | Someone who needs a ride |
| **Cluster** | Lime circle with number | Several people in one spot (`6`) |
| **Match overlap** | Thick lime segment on the route | The part of two routes that overlap |

### Map interactions
- **Hover an arrow**: a name tag pops up (`HAMZA · 8:15 · BIKE · 1 SEAT`), its route draws in as a dashed line, and the overlapping part with your route glows lime.
- **Click an arrow**: opens its card in the right panel.
- **Cursor magnet (light)**: arrows near the cursor lean slightly toward it, a small nod to the landing page.
- **Time scrubber** (bottom of map): a slider from *now* to *+3h* that filters which arrows show. Dragging it makes arrows fade in and out by departure time.
- **Live updates**: new requests appear with a drop + ripple animation; expired ones fade out.

### Mode toggle behaviour
- Switching mode cross-fades the arrows (drivers ↔ riders) and swaps the matches list, the primary button label and the empty-state text.
- The toggle is a pill with a sliding lime highlight; small bike/person icons on each side.

---

## 5. Matches panel ("Going your way")

- Header: big count + range, e.g. **6 going your way** · `8:00–8:30`.
- Sort: `Best match` (default) · `Soonest` · `Closest pickup`.
- Filter chips (from preferences): `Women only` · `Verified students` · `Bike` · `Car` · `Free` · `Split fuel`.

### Match card (before connecting)
Shows only safe, limited info:
- First name + avatar initial, **verified** badge if verified.
- Route summary: `start area → end area` (area level, not exact address).
- Time + flexibility: `8:15 ±15 min`.
- Vehicle + seats (drivers) or seats needed (riders).
- Cost sharing tag: `FREE` / `SPLIT FUEL` / `Rs 150`.
- **Match score**: a small bar or `92%`, based on route overlap + time gap.
- Button: `Connect`.

Hovering a card highlights that person's arrow and route on the map (and vice versa).

---

## 6. Posting: step-by-step popup

A centred modal with a progress bar styled as a mini road: dots for each step and a lime arrow moving along it. `Back` / `Next` at the bottom; `Esc` closes with a "discard draft?" check.

| Step | Title | Fields |
|---|---|---|
| 1 | **Where?** | From · To (search with autocomplete, or `Pick on map` opens a mini-map inside the modal). Swap button ⇅. |
| 2 | **When?** | Date · Time · Flexibility (`exact`, `±15`, `±30`, `±60` min) · Repeat (`one time` or pick weekdays, for daily campus runs) |
| 3 | **Ride details** | *Need a ride*: seats needed (1–3). *I'm going*: vehicle (`Bike` / `Car`) + free seats (bike max 1, car 1–4). |
| 4 | **Preferences** | Gender (`Women only` / `Men only` / `Anyone`) · Verified students only (toggle; sub-option `same university`) · Cost sharing (`Free` / `Split fuel` / `Fixed amount` + Rs field) |
| 5 | **Review** | A **ticket / boarding-pass** card summarising everything. Button: `Go live` |

**On `Go live`**: the modal shrinks into a lime pin that drops onto the map at your start point, your route draws in, and the matches panel updates with a count tick-up animation.

**Defaults**: preferences pre-fill from Profile (step 4 shows "using your defaults, edit").

---

## 7. Connecting

Both sides must accept before anything private is shared.

### States
| State | What the user sees |
|---|---|
| `Not connected` | Limited match card (section 5). Button: `Connect` |
| `Request sent` | Card shows `Waiting for Hamza…`, button `Cancel request` |
| `Request received` | Notification + card with `Accept` / `Decline` |
| `Connected` | Card unlocks (**folder tab opens** animation): full request (exact pickup area, notes, preferences), chat opens |
| `Ride scheduled` | Both confirmed in chat → ride card moves to *My rides → Upcoming* |
| `Live` | On the day: ride card shows countdown, `I'm here` / `Running late` buttons |
| `Done` | Quick rating (👍 / 👎 + optional tags) and `Ride again` |

### Connect panel (right side)
- Top: both routes on a mini-map with the lime overlap.
- Middle: their request card (locked or unlocked).
- Bottom: action button for the current state.

---

## 8. Chat (slide-in panel)

Opens from a connected card or a notification. The map stays visible; the shared route is highlighted on it while chat is open.

- **Header**: person(s) avatars · names · verified badges · `⋯` menu (view profile, report, block).
- **Pinned ride bar** (under header): `8:15 · Pickup: [their chosen point] · Bike · Split fuel`. Click it to edit (both see changes).
- **Messages**: simple bubbles. Yours lime with black text, theirs white with outline.
- **Quick actions** (chips above input): `Suggest pickup point` (drops a pin on the main map and sends it as a map card) · `On my way` · `5 min` · `At the gate` · `Confirm ride`.
- **Confirm ride**: sends a confirmation card. When the other person taps it too, the ride is scheduled.
- **Group rides**: if a driver connects with 2+ riders for one trip, it becomes one group room with all members in the header.
- Panel can expand to a wider view (`⤢`) for longer chats.

---

## 9. Other sections (left rail)

### My rides
- Folder tabs: **Upcoming** · **Live** · **Past** · **My posts** (active requests/trips, with `Edit` / `Pause` / `Delete`).
- Ride card: date, time, route mini-line, people avatars, status chip, `Open chat`.
- Past rides: `Rate` (if not rated) and `Ride again`.

### Ride again
- **Companions**: grid of people you've ridden with (avatar, name, number of rides together, usual route).
- **Frequent routes**: your common routes as cards (`Home → Campus · 12 rides`).
- `Ride again` opens the step-by-step popup **pre-filled** (route, time, preferences) and sends a direct connect request to that companion, skipping matching.

### Profile & verification
- Avatar, name, gender (used for gender-preference matching), bio line.
- **Verification**: university email (gives the `Verified student` badge + university name) and phone number. Show status: `Not verified` → `Pending` → `Verified ✓`.
- Ratings summary: rides completed, 👍 percentage.
- **Default preferences**: same fields as step 4, used to pre-fill posts.
- Saved places (e.g. "Home", "Campus"), user-named and user-set.
- Safety: blocked users list, emergency contact (for "share my ride" feature, optional).

### Notifications
- Bell with lime dot + count. Dropdown list, grouped by `Today` / `Earlier`.
- Types: new match for your post · connect request · request accepted · new message · ride reminder (30 min before) · ride starting · rate your ride.
- Live events also show as a small **toast** (top-right, auto-hide 4s, click to open).

---

## 10. Empty, loading and error states

- **No matches yet**: map shows only your route; panel says *"No one on your road yet. We'll ping you when someone matches."* + `Widen time` / `Edit preferences` buttons.
- **First visit (no post)**: a gentle prompt card over the map: *"Where are you headed?"* → opens the popup.
- **Loading**: lane-dash skeleton lines that slide, like the landing road.
- **Location denied**: map centres on the user's saved place or asks them to search a start point.
- **Errors**: inline red outline + short message; never block the whole screen.

---

## 11. Mobile

- Map full screen; top bar shrinks to wordmark + toggle + bell.
- Left rail becomes a **bottom tab bar** (Map · My rides · Ride again · Profile).
- Matches panel becomes a **bottom sheet** (peek: count + first card; swipe up for list).
- Right panel (details/chat) becomes a **full-screen sheet** sliding up.
- Step-by-step popup becomes full-screen steps.
- No custom cursor; tap replaces hover (first tap shows tag, second opens card).

---

## 12. Motion

- Panels: slide + fade, 250ms, ease-out. Map never reloads when panels open/close.
- Mode toggle: highlight slides, arrows cross-fade 300ms.
- New arrow: drop + ripple. Match found: lime pulse on the arrow + count ticks up.
- Connect accepted: folder-tab open animation on the card.
- Respect `prefers-reduced-motion`: fades only.

---

## 13. Tech plan

| Part | Tool |
|---|---|
| Framework | Next.js (App Router), TypeScript |
| Map | **MapLibre GL** (`react-map-gl/maplibre`) with a light style, or `react-leaflet` + CARTO Positron for a simpler setup |
| UI animation | Framer Motion for panels, modal, toasts (GSAP stays on the landing page) |
| Styling | Tailwind CSS |
| State | Zustand (mode, filters, open panel, draft post) |
| Realtime | Backend realtime channel for live posts, connect states, chat (backend TBD) |
| Forms | React Hook Form + Zod for the step-by-step popup |

### Structure (suggested)
```
app/
  (app)/dashboard/page.tsx
  (app)/rides/page.tsx
  (app)/ride-again/page.tsx
  (app)/profile/page.tsx
components/dashboard/
  TopBar.tsx            // wordmark, ModeToggle, search, bell, avatar
  ModeToggle.tsx
  LeftRail.tsx
  LiveMap.tsx           // map, layers, hover/click, time scrubber
  ArrowMarker.tsx       // you / driver / rider / cluster
  RouteLayer.tsx        // dashed routes + lime overlap
  MatchesPanel.tsx
  MatchCard.tsx
  SidePanel.tsx         // container for details / connect / chat
  ConnectPanel.tsx
  ChatPanel.tsx
  PostModal/            // Step1Where … Step5Review, RoadProgress
  Notifications.tsx
  Toasts.tsx
lib/
  types.ts              // Post, Match, Connection, Ride, Message
  mock.ts               // mock data for the demo
  store.ts
```

### Core data shapes (for front end + mock data)
```ts
type Mode = 'need' | 'going';

type Post = {
  id: string;
  userId: string;
  mode: Mode;
  from: { label: string; lat: number; lng: number };
  to:   { label: string; lat: number; lng: number };
  time: string;              // ISO
  flexMin: 0 | 15 | 30 | 60;
  repeatDays?: number[];     // 0–6
  vehicle?: 'bike' | 'car';  // going only
  seats: number;
  prefs: {
    gender: 'women' | 'men' | 'any';
    verifiedOnly: boolean;
    sameUni?: boolean;
    cost: { type: 'free' | 'split' | 'fixed'; amount?: number };
  };
  status: 'live' | 'paused' | 'expired';
};

type Match = { post: Post; score: number; overlapKm: number; timeGapMin: number };

type Connection = {
  id: string;
  postIds: [string, string];
  status: 'sent' | 'received' | 'connected' | 'scheduled' | 'live' | 'done' | 'declined';
};
```

---

## 14. Open questions

- Map: MapLibre (prettier, custom style) or Leaflet (simpler)?
- Should drivers see riders' exact pickup only after connecting? (Current design: yes, area-level before.)
- Live location sharing during a ride: include for the demo or skip?
- Rating: simple 👍/👎 or 5 stars?
- Max time scrubber range: 3 hours, or a full day?