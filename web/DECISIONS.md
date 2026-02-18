# Design Decisions & Trade-offs

## What was built

A CPG IDE with two interactive graph views:

1. **Package Architecture Map** — overview of inter-package dependencies, entry point for exploring the codebase at a high level
2. **Call Graph Explorer** — per-function neighborhood (callers + callees), launched from Symbol Search

## Key choices

### Technology stack

- **Next.js 16 + TypeScript** — App Router lets server components run SQLite queries directly in API routes without a separate backend process. TypeScript catches the schema mismatches that are easy to introduce with a 900 MB database.
- **React Flow (@xyflow/react)** — handles pan/zoom, node dragging, MiniMap, and edge rendering out of the box. Alternative (D3 force layout) would require reimplementing all of this.
- **better-sqlite3** — synchronous SQLite driver, zero-latency for read-only queries, no connection pool overhead. The DB is mounted read-only in Docker so WAL mode is not needed.

### Why Package Architecture Map as the entry point

The package graph gives an immediate structural overview of the whole codebase without requiring any prior knowledge. A developer landing on the tool for the first time sees which modules are most connected, can identify hotspot files within any package, and can read the source — all in one flow. The call graph is deeper but requires knowing which function to start from.

### Database access pattern

- `getDb()` uses `globalThis.__cpgDb` singleton — Next.js dev mode re-imports modules on HMR, so without a global the connection would be re-opened on every hot reload
- SQLite pragmas: `query_only = ON`, `temp_store = MEMORY`, `cache_size = -20000` — read-heavy workload tuning without WAL (incompatible with read-only mount)
- All heavy queries use pre-built dashboard views (`dashboard_package_graph`, `dashboard_file_heatmap`, `dashboard_function_detail`, `dashboard_package_treemap`) — the CPG generator already aggregated the raw 1.5M-edge graph into these views
- `dashboard_package_treemap` schema is probed at runtime via `PRAGMA table_info` (column names vary); result used to size package nodes by real complexity. Falls back to edge-weight importance if the table is absent

### Graph layout

- **Package graph**: force-directed with golden-ratio spiral seed. Deterministic starting positions mean the layout is stable between page loads even though force simulation is non-deterministic in theory (floating point is consistent given same input order)
- **Call graph**: multi-depth layered layout. Callers at `y = -depth × 210`, callees at `y = +depth × 210`. Hierarchical structure shows call direction at a glance; depth-2 nodes appear at ±420 px so the BFS expansion is visually legible
- Force simulation runs synchronously in `useMemo` on the main thread. A Web Worker would eliminate jank but adds significant complexity for a prototype

### Client-side subgraph filtering

The full package graph (2000 edges) is fetched once on load. The overview shows the top-25 most-connected packages; clicking a node switches to its 1-hop neighborhood — computed client-side without an extra API call. This makes navigation instantaneous.

### Call graph traversal

**Primary path**: BFS over `cpg_edges` with `kind='call'` (ID-based, accurate). A schema probe via `PRAGMA table_info` auto-discovers column names so the query works across CPG generator versions. Callees are traversed 2 hops; callers 1 hop (caller BFS fans out too aggressively).

**Fallback path**: when `cpg_edges` is unavailable or returns no neighbours, falls back to resolving `dashboard_function_detail.callers/callees` (comma-separated names) via `symbol_index`. When a name is ambiguous (same function name in multiple packages), the first match is used — a known approximation.

## Trade-offs

| Decision | Upside | Downside |
|---|---|---|
| Force layout on main thread | Simple, no Worker boilerplate | Causes jank on large neighbourhoods (>40 nodes) |
| Client-side neighbourhood filtering | Instant navigation | Requires loading 2000 edges upfront (~200KB JSON) |
| BFS via cpg_edges with schema probe | ID-based, accurate, multi-hop | PRAGMA probe adds ~1 ms on first call; column names assumed standard |
| Name-based fallback for call graph | Works when cpg_edges schema differs | Ambiguous when same function name exists in multiple packages |
| 25 nodes in overview | Readable without zoom | Users can't see the full package graph at once |
| Multi-depth layered call graph layout | Clear caller/callee direction + depth | Wide at depth-2 if fan-out is large (>15 callees per level) |
| dashboard_package_treemap probe for node sizing | Uses actual complexity data as spec requires | Probe runs on first load; gracefully falls back to edge weight if table/column absent |
| Package → functions drill-down | Closes spec gap; direct path from package view to call graph | Extra API call per package selection |

## Fourth module

**Node Exporter** (`github.com/prometheus/node_exporter`) was added as the fourth module via the `-modules` flag, providing a richer cross-module dependency picture (prometheus · client_golang · prometheus-adapter · node_exporter).
