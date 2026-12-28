# AeroLogic — Competitive Rescue Drone AI

Interactive **3D AI simulation and verification workbench** built for the **CSC-202L Artificial Intelligence Complex Computing Problem (CCP)** — *Designing an AI Agent for Competitive Rescue Drone Navigation* (University of Engineering and Technology, New Campus, Lahore).

AeroLogic models a flooded-village disaster zone where two competitive rescue drone teams (**Team A** maximizing and **Team B** minimizing `score(A) - score(B)`) navigate under strict **First-Order Logic (FOL)** and **Prolog** rules using **Minimax** and **Alpha-Beta pruning**.

---

## Key Features

- **3D Flooded-Village Arena (`Three.js` / WebGL)**
  - Interactive 4×4 raised-pad disaster grid surrounded by low-profile animated floodwater, distant hills, submerged village huts, shoreline ripples, driftwood, floating rescue boats, and sandbag levees—designed so even the **Low** camera angle stays completely unobstructed.
  - Stranded villager figures (`+2` to `+5`) matching each rescue site's point value, waving for help with expanding SOS rings.
  - Cardinal move-order badges (`↑U`, `→R`, `↓D`, `←L`) reflecting deterministic tie-breaking order.
  - Camera presets (**Iso**, **Top**, **Low**, **Track A**, **Track B**), optional **Orbit**, **Dusk / Night** lighting toggle, toggleable **Web Audio** sound effects, and a collapsible single-row command dock (`H` shortcut).
  - **Play Modes**: AI vs. AI (Alpha-Beta / Minimax / Greedy per team), Play Team A, Play Team B, and Free Play with click-to-move validation.
  - **Post-Game Safe-Haven Drop-Off (Visual Epilogue)**: When a match ends, both drones fly along glowing evacuation arcs to their off-grid **SAFE A** and **SAFE B** relief camps with wooden piers, pulsing rings, particle bursts, and celebrating rescued villager figures (up to 5 per team). This animation is strictly visual and does **not** alter Prolog rules, scores, or search counts.

- **First-Order Logic & Interactive Prolog Knowledge Base**
  - Displays all **7 formal FOL rules** mapped 1-to-1 to Prolog predicates.
  - Live query evaluator supporting `blocked/2`, `rescue_site/3`, `in_bounds/2`, `visited/2`, `opponent/2`, `adjacent/5`, `legal_move/5`, `available_moves/3`, `forced_pass/2`, `score_update/5`, `game_over/2`, and `terminal_utility/2` with step-by-step proof traces and strict numeric input validation.
  - Built-in preset buttons for legal moves, blocked/visited/bounds rejections, reward collection, forced pass, game over, terminal utility, visited state, adjacency order, and opponent lookup.
  - Live preview, copy, and `.pl` download of `rescue_drone.pl` (including a runnable `verify_rules/0` SWI-Prolog self-test predicate).

- **Search Tree & Alpha-Beta Pruning Visualizer**
  - Side-by-side **Minimax vs. Alpha-Beta** metrics (best move, utility, nodes visited, branches pruned, execution time, node reduction %).
  - Interactive clickable SVG search tree (plies 0–3) showing MAX/MIN nodes, principal variation (PV), and pruned branches.
  - Step-by-step **Alpha-Beta cutoff trace** explaining every `alpha_cutoff` and `beta_cutoff`.
  - **Greedy vs. Optimal** opening comparison demonstrating lookahead advantage and a cross-scenario node-count bar chart.

- **Scenarios & Custom 4×4 Grid Builder**
  - Includes all mandatory manual scenarios plus a bonus Greedy Trap demonstration.
  - Interactive **Custom 4×4 Grid Builder** with brush tools (`Blocked`, `Open`, `Site +2..+5`, `Start A`, `Start B`), configurable turn limit (`maxTurns`), live Minimax/Alpha-Beta readout, and one-click loading into the 3D Arena.

- **Technical Report & Exportable Deliverables**
  - Printable report view with problem formulation, worked state transitions, Prolog verification results, node-count benchmarks, cutoff trace, and editable 1–4 student group member contributions (saved in `localStorage`).
  - One-click export modal for:
    - `rescue_drone.pl` — SWI-Prolog knowledge base with `verify_rules/0`
    - `drone_agent.py` — Python controller using `pyswip` (queries Prolog at every node without duplicating rules)
    - `README.md` — SWI-Prolog & Python setup guide
    - `technical_report.md` — Complete Markdown CCP report

---

## Problem Formulation (CSC-202L Manual)

| Property | Specification |
| :--- | :--- |
| **Grid** | `4 × 4` (1-indexed coordinates `(row, col)`) |
| **Teams** | Team A (`MAX`, Amber) and Team B (`MIN`, Cyan) |
| **Starting Cells** | Team A at `(1,1)`, Team B at `(4,4)` (both initially marked visited) |
| **State Tuple** | `(posA, posB, visited, scoreA, scoreB, currentPlayer, turnsRemaining, consecutivePasses)` |
| **Move Order & Tie-Break** | Strictly `Up`, `Right`, `Down`, `Left` — first move retained on ties |
| **Legal Move** | Adjacent (Manhattan distance 1), in bounds, not blocked, not occupied by opponent, not previously visited |
| **Forced Pass** | Required when `available_moves` is empty |
| **Reward Collection** | Entering an unclaimed rescue site immediately adds its value (`+2` to `+5`) once |
| **Terminal Conditions** | `turnsRemaining <= 0` (`8` turns in the manual) **OR** `consecutivePasses >= 2` |
| **Utility Function** | `score(A) - score(B)` |

---

## Benchmark Verification Results

| Scenario | Optimal First Move | Utility (A − B) | Minimax Nodes | Alpha-Beta Nodes | Branches Pruned | Node Reduction |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Main Supplied Grid** | `Down` | `-2` | `59` | `45` | `3` | `23.7%` |
| **Forced-Pass Case** | `Pass` | `-12` | `50` | `50` | `0` | `0.0%` |
| **Draw Configuration** | `Right` | `0` | `59` | `39` | `4` | `33.9%` |
| **Greedy Trap Demo** *(Bonus)* | `Right` | `+5` *(Greedy: `-8`, swing `+13`)* | `116` | `57` | `6` | `50.9%` |

Both **Minimax** and **Alpha-Beta** produce identical optimal moves and utilities across all scenarios because cutoffs (`alpha >= beta` and `beta <= alpha`) preserve strict `>` / `<` first-move tie-breaking.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8
- **3D Rendering**: Three.js (`OrbitControls`, `RoomEnvironment`)
- **UI & Motion**: Tailwind CSS v4, Framer Motion, Lucide React
- **Audio**: Procedural Web Audio API (muted by default)
- **Persistence**: Browser `localStorage` (team member table only; no backend or database required)
- **Exported AI Code**: SWI-Prolog (`.pl`) + Python (`pyswip`)

---

## Running Locally

> **Note:** Do **not** double-click `index.html` directly over `file://`—browsers cannot run TypeScript/JSX modules without a dev server.

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended)

### Start the Web App
```bash
npm install
npm run dev
```
Open the local URL displayed in your terminal (default: `http://localhost:3000`).

### Build & Lint
```bash
npm run lint     # TypeScript type-check (tsc --noEmit)
npm run build    # Production bundle in dist/
npm run preview  # Preview the production build locally
```

---

## Running the Exported Prolog + Python Agent

Export `rescue_drone.pl` and `drone_agent.py` from the **Export Files** modal inside the app, place them in the same folder, and run:

1. **Install SWI-Prolog** and verify:
   ```bash
   swipl --version
   ```
2. **Test the Prolog knowledge base directly**:
   ```prolog
   ?- [rescue_drone].
   ?- verify_rules.
   ```
3. **Install `pyswip` and run the Python AI agent**:
   ```bash
   pip install pyswip
   python drone_agent.py
   ```

---

## Project Structure

```text
├── index.html                    # Entry HTML & metadata
├── vite.config.ts                # Vite configuration (uses import.meta.dirname)
├── package.json                  # Scripts & dependencies
├── .env.example                  # Placeholder env template (no real secrets)
├── src/
│   ├── App.tsx                   # App shell, navigation, Arena HUD & controls
│   ├── index.css                 # Tailwind v4 theme tokens & print styles
│   ├── main.tsx                  # React entry point
│   ├── engine/
│   │   ├── types.ts              # Shared domain types & MOVE_ORDER
│   │   ├── prologEngine.ts       # FOL rules, PrologKnowledgeBase & query evaluator
│   │   ├── searchAgent.ts        # Minimax, Alpha-Beta, Greedy & cutoff tracer
│   │   ├── scenarios.ts          # Official & bonus grid configurations
│   │   ├── artifacts.ts          # Generators for .pl, .py, README.md & report.md
│   │   └── audio.ts              # Optional procedural sound effects
│   └── components/
│       ├── DroneArena3D.tsx      # 3D flooded-village scene & Safe-Haven camps
│       ├── LogicLabView.tsx      # FOL rules & interactive Prolog evaluator
│       ├── SearchTreeView.tsx    # Interactive SVG tree & cutoff trace
│       ├── ScenariosView.tsx     # Benchmark table & custom 4×4 grid builder
│       ├── ReportView.tsx        # Printable CCP technical report
│       └── ExportModal.tsx       # Download/copy modal for deliverables
```

---
