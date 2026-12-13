# Ça Vac? — HEC Paris ↔ Paris Route Planner

> **SAVAC or public transit?** A decision-first commute planner built for the HEC Paris community, comparing campus SAVAC shuttles against Île-de-France public transit side-by-side—with 1-click Citymapper handoffs.

Shared with HEC Paris classmates and used daily for campus-to-Paris commutes.

---

## The Problem

HEC Paris sits in Jouy-en-Josas, ~20 km southwest of central Paris. Students and staff commuting between campus and the city face a recurring daily decision: **take the free campus SAVAC shuttle (then transfer to Metro/RER), or take public transit the whole way (RER C / Bus)?**

Mainstream apps like Google Maps and Citymapper can't answer this cleanly because they don't know about the private SAVAC network:

- **Schedules live in a static bilingual PDF** (`Planning SAVAC-2026.pdf`), forcing students to cross-reference PDF tables against transit apps in their head.
- **Hubs change by day and holiday:** weekdays serve **Pont de Sèvres** (M9/T2) and **Massy-Palaiseau** (RER B/C/T12), while Saturdays, Sundays, and French bank holidays shift to **Denfert-Rochereau** (M4/M6/RER B), plus late-night Friday/Saturday return shuttles (`00:00`, `01:30`, `03:00`).
- **Shuttle timing is deceptive:** a shuttle that looks faster on paper can lose to pure public transit once you factor in waiting for the next departure, N118/A86 rush-hour traffic, and the transfer walk to the Metro/RER platform.

## The Solution

**Ça Vac?** turns a 3-app mental calculation into a single 5-second decision:

1. **Instant Verdict Banner:** Enter any Paris or Île-de-France destination (station, address, restaurant, or landmark) and choose **Leave Now**, **Leave At**, or **Arrive By**. The app immediately recommends the winning option—quantifying exact minutes saved (or how much later you can leave).
2. **Apples-to-Apples Comparison:** Stitches each viable SAVAC shuttle leg (with realistic 4–5 min hub transfer/boarding buffers and traffic-aware driving times) onto live public transit connections, then compares them directly against pure public transit itineraries.
3. **1-Click Navigation Handoff:** Every itinerary links directly into **Citymapper** (universal app/web deep links) for live turn-by-turn transit guidance and **Google Maps** for live shuttle corridor traffic.
4. **Built-in Daily SAVAC Schedule:** Quick modal showing today's active hubs, stop notes, Google Maps pins, and upcoming departures—automatically aware of weekends, French public holidays, and late-night service.

---

## Product & Strategy Highlights

Designing this for real daily commuters meant making deliberate product and cost trade-offs:

- **Decision-first mobile UX:** Commuters check this while walking out the door. On mobile, the UI leads with the headline verdict and automatically opens the winning tab (*SAVAC* vs. *Public Transit*) while filtering out Pareto-dominated or unrealistic wait options.
- **Don't rebuild Citymapper—complement it:** Instead of building complex turn-by-turn navigation or map tiles, Ça Vac? owns the *decision layer* that existing apps miss and hands off execution to Citymapper in one tap.
- **Near-zero-cost open-data stack:** Built to stay sustainably free to run without recurring SaaS burn:
  - **Transit routing:** [Transitous](https://transitous.org/) (open-source MOTIS routing over Île-de-France/IDFM transit feeds).
  - **Multi-source Paris search:** Fuses Transitous stops, Photon (OpenStreetMap POIs), France's official **BAN** street address API (IGN Géoplateforme), and curated campus/Paris presets—with strict Île-de-France filtering, custom ranking, spatial deduplication, and a circuit breaker if Photon rate-limits.
  - **Traffic-aware shuttle ETAs with graceful fallback:** Optionally queries Google Routes API (`TRAFFIC_AWARE`, compliant with Google's no-caching terms) and automatically falls back to calibrated N118 / A86 / D446 rush-hour traffic multipliers when unconfigured or unreachable.
- **Structured schedule ingestion:** Includes a PDF parser (`unpdf`) to convert the official annual `Planning SAVAC` PDF into clean JSON, making yearly timetable updates fast and repeatable.

---

## Architecture Overview

```text
User Query (Destination + Direction + Leave Now / Leave At / Arrive By)
  │
  ├──▶ /api/geocode
  │      └── Parallel fusion: Transitous Stops + Photon (OSM POIs) + France BAN + Presets
  │            └── Strict Île-de-France filter → Ranking & noise pruning → Deduplication
  │
  └──▶ /api/routes
         ├── SAVAC Schedule Engine (Europe/Paris DST-safe, French holidays, night service)
         ├── Corridor Driving ETA (Google Routes TRAFFIC_AWARE → fallback N118/A86 model)
         ├── Transitous Public Transit Routing (hub-to-destination & pure campus-to-destination)
         └── Stitch + Buffer (4–5 min) + Pareto Prune → Verdict + Citymapper Deep Links
```

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Data & Routing:** Transitous API, Photon (OSM), IGN Géoplateforme BAN, Google Routes API (optional), `unpdf`
- **Testing:** Vitest unit test suite covering route planning, schedule/DST/holiday resolution, traffic fallbacks, geocoding fusion, Citymapper links, and PDF parsing
- **Security:** Strict CSP & security headers configured in `next.config.ts`

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Configure environment variables
cp .env.example .env.local
# Add GOOGLE_MAPS_API_KEY for live Routes API traffic (falls back to calibrated model if omitted)
# Add TRANSITOUS_CONTACT_EMAIL for Transitous API User-Agent compliance

# 3. Start the dev server
npm run dev

# 4. Run unit tests
npm test
```

Open [http://localhost:3000](http://localhost:3000) to view the app.

---

## License

MIT — see [LICENSE](./LICENSE).
