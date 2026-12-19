# Rastaa — Landing Page Design

> Scope: landing page only. App screens (post request, live feed, connect, chat, ride again) get their own doc later.

---

## 1. What Rastaa is (one line)

Rastaa connects people going the same way — block to block, home to campus, city to city — so nobody has to travel alone. One person needs a ride, another is already going by bike or car; Rastaa matches them, they connect, chat, and ride together again later.

## 2. The landing page idea: "The Road"

The landing page is a **first-person ride down an endless road**, seen from the rider's seat.
Scrolling = moving forward. As you ride, **signboards appear on the left and right of the road** and each one carries one piece of the story or one feature. Your cursor is a **lime location arrow** that interacts with everything on the road.

It is a story in fragments, not a full narrative: a few words per scene, mostly feeling and motion.

**Rules**
- No real place names anywhere. Use generic labels: `Home`, `Campus`, `Block A → Block C`, `City → City`, `Office`.
- Copy is short. Max ~12 words on any sign face.
- The page should feel calm and airy (white), with lime as the only "alive" color.

---

## 3. Visual style

### Color palette
| Token | Value | Use |
|---|---|---|
| `--white` | `#FFFFFF` | Page background, sky, fog |
| `--paper` | `#F4F4F2` | Road surface, sign faces, cards |
| `--ink` | `#0A0A0A` | Text, outlines, lane lines |
| `--lime` | `#B8E600` *(confirm exact hex from palette card)* | Cursor, rider arrows, active states, links between riders, CTA |
| `--grey` | `#9A9A9A` | Secondary text, far objects |

Lime is used sparingly: only things that are "alive" (you, other riders, connections, the CTA).

### 3D look
- **Line-art / low-poly**: white objects with black outlines (toon outline or edge lines), flat shading, almost no textures.
- **White fog** toward the horizon, so objects emerge out of white space as you approach. This is what makes a 3D scene feel white and clean.
- Road: light grey surface, black dashed centre line, thin black edges.
- Roadside: simple poles, a few minimal trees (cones/spheres), street lamps, low blocky buildings far away in grey. Keep it sparse.
- The bike: simple low-poly handlebar + front wheel visible at the bottom of the screen (rider's view), black outline, a small lime detail.

### Typography
- **Display**: a heavy grotesk for the wordmark and sign headlines (e.g. *Inter Tight Black*, *Archivo Black*, or *Neue Haas Grotesk Display* if licensed).
- **Body**: *Inter* or *Geist*, 14–16px, regular.
- **Labels/tags**: monospace (e.g. *Geist Mono*) in small caps for rider tags and counters: `HAMZA → CAMPUS · 8:15`.

---

## 4. Scenes along the road

Scroll progress `0 → 1` maps to the camera's distance down the road. Each scene is anchored at a point on the road. Signs alternate left / right.

| # | Scroll | Scene | What you see | Sign text (draft) |
|---|---|---|---|---|
| 0 | 0.00 | **Start** | Camera still. Giant **RASTAA** wordmark painted across the sky/horizon. Road vanishes into white. Bike handlebar at bottom. Hint: `scroll to ride ↓` | — |
| 1 | 0.08 | **Alone** | Empty road. One lime arrow (you) far ahead on the road. Quiet. | Left: *"Same road. Every day. Alone."* |
| 2 | 0.20 | **Others** | Rider arrows fade in on the roadside with name tags and routes. A counter appears. | Right: *"Turns out, others go your way too."* Counter: `4 GOING YOUR WAY` |
| 3 | 0.32 | **Match** | Arrows near your route snap toward the road and link to you with dotted lime lines. | Left: *"Same route. Same time. Matched."* |
| 4 | 0.45 | **Need a ride** | Sign with a folder tab. | Right tab: **Need a ride** — *"Post where you're going, when, and who you'd ride with."* |
| 5 | 0.55 | **I'm going** | Sign with a folder tab. | Left tab: **I'm going** — *"Got a bike or car? Share your seats and your route."* |
| 6 | 0.65 | **Connect & chat** | Chat bubbles float up beside the road. | Right: *"Connect first. Then see each other's plan. Then chat."* Bubbles: *"pickup at the main gate?"* / *"5 min 👍"* |
| 7 | 0.77 | **Ride again** | Small cluster of arrows that rode together, now riding side by side. | Left tab: **Ride again** — *"Found your people? Schedule the next ride together."* |
| 8 | 0.88 | **Anywhere** | Road splits into a junction sign. | Overhead sign: `BLOCK → BLOCK` · `HOME → CAMPUS` · `CITY → CITY` |
| 9 | 1.00 | **Arrival** | Road ends at a big lime pin. Camera slows and tilts up slightly. | **"Drop your pin."** Buttons: `Log in` · `Sign up` |

### Folder-tab signs
Feature signs (4, 5, 7) use the folder-tab design from the inspo:
- A tab sticks up from the top edge of the sign with an icon + label.
- On hover, the sign face slides up like a folder opening and shows 1–2 lines of copy + a tiny illustration.
- The three feature tabs also exist as a **stacked set** in the final scene (behind the CTA), so users can revisit them.

---

## 5. Cursor interactions (core of the page)

### 5.1 The cursor itself
- Custom SVG **location arrow**: lime fill, 2px black outline, ~28px.
- Rotates smoothly to point in the direction of mouse movement (lerped).
- Default system cursor hidden on desktop. On touch devices: no custom cursor.
- States:
  - `idle` — slow pulse ring.
  - `hover` (over a sign/rider) — grows to 1.3×, small label appears next to it (`open`, `connect`).
  - `pulling` — faint lime halo when riders are being attracted.
  - `press` — squashes slightly on mouse down.

### 5.2 Arrow pulls riders
- Rider arrows stand on the roadside (scenes 2–3, and scattered elsewhere).
- When the cursor comes within ~150px (screen space) of a rider, the rider **leans and drifts toward the cursor** (spring physics).
- Hold still near a rider for ~0.6s → it **snaps**: a dotted lime line connects it to your cursor and its tag flips to `MATCHED`.
- Linked riders trail behind the cursor like a small convoy until you move far away, then they spring back.
- Counter on scene 2 updates as you collect riders: `4 GOING YOUR WAY → 5`.

### 5.3 Signs react
- Signs **tilt toward the cursor** (max ~8°) as it moves across them.
- On hover: sign face lifts slightly, outline turns lime, folder tab opens and reveals the copy.
- Click a feature sign → it pops out into a flat 2D card overlay with a bit more detail and a `Try it` link (goes to sign-up). Close returns to the road.

### 5.4 Steer the bike
- Cursor **X position** steers: the bike and camera drift slightly left/right in the lane and the handlebar rotates (max ~10°).
- Cursor **Y position** controls a subtle camera tilt (look up/down a bit).
- Scroll speed affects the ride: faster scroll → slight FOV widen + speed lines at the screen edges + lane dashes stretch.
- Everything is eased (lerp ~0.08) so it feels smooth, never jerky.

### 5.5 Drop a pin
- Click anywhere on the **road surface** (raycast) → a lime pin drops with a bounce and a ripple ring on the road.
- A tiny card pops above it: `NEW REQUEST · NOW · 1 SEAT`, then rider arrows nearby turn their heads toward it.
- Pins stay on the road as you ride past them (max ~5; oldest fades out).
- On the final scene, clicking the big pin = `Sign up`.

---

## 6. Motion details

- **Intro (on load)**: white screen → road lines draw in from the horizon → wordmark letters drop in one by one → handlebar slides up from the bottom. ~1.8s total.
- **Sign entry**: signs rise out of the ground with a small overshoot as they come within range.
- **Text**: sign headlines reveal word by word when the sign is closest to the camera.
- **Progress bar**: thin line at the top of the screen styled as a mini road, with a lime dot showing your position and small ticks for each scene.
- **Ambient life**: a few rider arrows move along the road in the distance at all times, so the world never feels frozen.
- **Reduced motion** (`prefers-reduced-motion`): no camera sway, no speed lines, signs fade instead of rising; the scroll still moves forward.

---

## 7. Layout & UI chrome

- **Top bar** (fixed, transparent): `RASTAA` small wordmark left · `How it works` · `Log in` (outlined pill) right.
- **Bottom-left**: scroll hint on load, which turns into the scene label as you ride (`02 — OTHERS`).
- **Bottom-right**: sound toggle (optional: soft wind + bike hum, off by default).
- **Final CTA**: HTML overlay centred on screen, big black type, lime primary button.

---

## 8. Tech plan

| Part | Tool |
|---|---|
| Framework | Next.js (App Router), TypeScript |
| 3D | three.js via **React Three Fiber** + **drei** |
| Scroll | **GSAP ScrollTrigger** (tall scroll container; progress drives camera Z) + **Lenis** for smooth scroll |
| Cursor physics | Small custom spring/lerp code (or `@react-spring/three` for riders) |
| Signs | 3D board meshes + **drei `<Html transform>`** for the sign face content, so text is real HTML (crisp, clickable, accessible) |
| Outlines | drei `<Outlines>` or `<Edges>` for the black line-art look |
| Styling | Tailwind CSS for overlays and chrome |

### Structure (suggested)
```
app/
  page.tsx                // landing
components/landing/
  RoadScene.tsx           // Canvas, fog, lights, camera rig
  Road.tsx                // road segments + lane dashes (instanced)
  Roadside.tsx            // poles, trees, buildings (instanced)
  Bike.tsx                // handlebar + wheel, steer logic
  Sign.tsx                // generic sign (tilt, hover, folder tab)
  Riders.tsx              // rider arrows + attraction/snap logic
  PinDrop.tsx             // click-to-drop pins
  Cursor.tsx              // custom lime arrow cursor (DOM)
  ProgressRoad.tsx        // top progress bar
  FinalCTA.tsx            // arrival overlay
lib/
  scenes.ts               // scene data: position, side, text, type
  useScrollProgress.ts
```
All sign copy and positions live in `scenes.ts` so text can change without touching 3D code.

### Performance
- Instanced meshes for repeated objects (dashes, poles, trees).
- Cap device pixel ratio at 1.5; no real-time shadows (fake a soft blob under the bike/riders).
- Only render signs within a distance window.
- Target 60fps on a mid laptop; test on the demo machine early.

### Mobile fallback
- Same scroll story, but simpler: lower object count, no cursor features (touch: tap a sign to open, tap the road to drop a pin).
- If the device is weak (low FPS detected), switch to a 2D side-view version or static illustrated scenes.

---

## 9. Open questions

- Exact lime hex from the palette card.
- Display font: which one, and is it licensed?
- Should the bike change into a car partway (e.g. at the **City → City** scene)?
- Sound: include it or skip it?
- What does `How it works` in the top bar do: jump to scene 4, or open a 2D overlay?