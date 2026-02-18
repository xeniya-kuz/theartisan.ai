---

## Solution

### What was built

Two interactive graph views on top of the CPG database:

**1. Package Architecture Map** (default view)

Renders inter-package dependency graph from `dashboard_package_graph` (~170 packages, ~400 edges). Overview shows the top-25 most-connected packages. Click any node to enter its 1-hop neighbourhood (capped at 40 strongest edges). Nodes are sized by total complexity from `dashboard_package_treemap` (falls back to edge-weight importance) and coloured by module. Adjacent edges animate on selection. All 2 000 edges are fetched once on load; neighbourhood switching is instant (no API call).

Clicking a package in the right panel reveals: hotspot files (by `dashboard_file_heatmap`), and **top functions by complexity** (via `dashboard_function_detail`) — clicking a function directly launches the Call Graph Explorer.

**2. Call Graph Explorer**

Multi-hop call graph via BFS over raw `cpg_edges` (kind=`call`): up to 2 hops of callees + 1 hop of callers (10–50 nodes). Layered layout makes depth legible — direct callers at y=−210, second-hop callers at y=−420, and so on. Clicking any node: navigates the call graph AND previews function metadata + source code in the sidebar. Navigation history stack lets you step back without resetting to the root function.

Falls back to name-based resolution from `dashboard_function_detail` when `cpg_edges` is unavailable.

---

### How to use

#### Package Architecture Map

| Action | Result |
|---|---|
| Click a node | Switch to its neighbourhood (up to 40 packages) |
| ← All packages | Return to top-25 overview |
| Filter box (top-left) | Fade non-matching nodes |
| Scroll / pinch | Zoom |
| Drag canvas | Pan |
| Drag a node | Reposition it |

#### Call Graph Explorer

1. Open the **Symbol Search** tab in the right panel
2. Type a function name (e.g. `HistoryQueryRange`, `AlertingRule`)
3. Click a result — the main pane switches to **Call Graph** mode
4. Breadcrumb shows: function name · N callers · M callees · K hops
5. Click any caller/callee node → navigates into its neighbourhood, **Function** preview panel updates (name, complexity, LOC, fan-in/out), source file opens automatically below
6. Use ← in the breadcrumb to step back; use **← Package graph** to return
7. **DB Queries** tab — browse all built-in SQL from the `queries` table shipped with the CPG database; click a row to expand the SQL

#### Lock button (🔒) in Controls

The lock controls **node interactivity**, not canvas navigation:

- **Unlocked** (default) — nodes can be dragged and selected
- **Locked** — node dragging and selection disabled; canvas pan and zoom still work

This matches `@xyflow/react` v12 semantics (lock = "interactive nodes" toggle, not full freeze).

### Fourth module

**Node Exporter** (`github.com/prometheus/node_exporter`) was added as the fourth module via the `-modules` flag, giving a cross-module dependency view across four modules: prometheus · client_golang · prometheus-adapter · node_exporter.

---

### Architecture

```
web/
  app/
    page.tsx              — root layout; switches main pane between graph modes
    api/
      package-graph/      — dashboard_package_graph edges + dashboard_package_treemap complexity
      package-functions/  — top functions by complexity for a package (dashboard_function_detail)
      call-graph/         — BFS call graph for a function ID
      function/           — function detail (dashboard_function_detail + symbol_index)
      file-heatmap/       — hotspot files per package
      source/             — raw source from sources table
      symbol-search/      — LIKE search over symbol_index
      queries/            — built-in queries from the queries table
  src/
    ui/
      PackageGraphView    — force-directed package graph (golden-ratio spiral seed)
      CallGraphPanel      — multi-depth layered call graph, history navigation
      SidePanel           — Packages · Symbol Search · DB Queries tabs + drawers
      SymbolSearch        — function search → launches call graph
    server/
      queries.ts          — all SQLite queries; cpg_edges schema probe + BFS; dashboard_package_treemap probe
    lib/
      types.ts            — shared TypeScript types
      db.ts               — globalThis singleton DB connection (read-only)
```

**Stack:** Next.js 16 · TypeScript · React 19 · @xyflow/react v12 · better-sqlite3

Design decisions and trade-offs: see [DECISIONS.md](./DECISIONS.md)

---

### Run with Docker (recommended)

**Step 1 — provide the database**

The archive does not include `data/cpg.sqlite` (it is ~900 MB). Place the generated database file at `./data/cpg.sqlite` relative to the project root. To generate it from scratch:

```bash
# From the project root — requires Go toolchain and submodules checked out
./cpg-gen  # or cpg-gen.exe on Windows
```

If you already have a pre-built `cpg.sqlite`, just copy it into `./data/`.

**Step 2 — build and start**

```bash
# From the project root (where docker-compose.yml lives)
docker compose up --build
```

Then open `http://localhost:3000`.

> `node_modules` is **not** included in the archive — the Dockerfile runs `npm install` inside the build container, so no local install is needed before `docker compose up --build`.

The Dockerfile uses a multi-stage build:
1. **deps** — installs build tools (python3, make, g++) and compiles `better-sqlite3`
2. **builder** — Next.js production build (`output: standalone`)
3. **runner** — slim image; standalone output + explicitly copied `better-sqlite3` native bindings

> **Note on `better-sqlite3`:** Next.js standalone file tracing does not always capture native `.node` binaries automatically. The Dockerfile includes an explicit `COPY` to guarantee the binding is available at runtime.

### Run locally (dev)

From `./web`:

```bash
npm install
CPG_DB_PATH=../data/cpg.sqlite npm run dev
```

---

### Preparing an archive (<500 MB)

The following directories are large and should be excluded before archiving:

| Path | Approx. size | Notes |
|---|---|---|
| `data/` | ~900 MB | CPG database — provide separately |
| `web/node_modules/` | ~300 MB | Rebuilt by Docker during `docker compose up --build` |
| `web/.next/` | ~50 MB | Build cache — rebuilt by Docker |
| `node_exporter/` | ~100 MB | Go module source — listed in submodules |
| `prometheus/` | variable | Go module source — listed in submodules |
| `client_golang/` | variable | Go module source — listed in submodules |
| `prometheus-adapter/` | variable | Go module source — listed in submodules |
| `cpg-gen.exe` | ~15 MB | Pre-built Windows binary — optional |

**Minimal archive contents** (all that is needed to run via Docker):

```
docker-compose.yml
web/              (without node_modules/ and .next/)
DECISIONS.md      (in web/)
README.md         (in web/)
```

The reviewer should place `cpg.sqlite` into `./data/` and run `docker compose up --build`.
