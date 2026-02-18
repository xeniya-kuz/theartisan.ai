import { getDb } from "@/server/db";
import type {
  CallGraphData,
  CallGraphNode,
  FileHeatmapRow,
  FunctionDetail,
  PackageGraphEdge,
  SymbolIndexRow,
} from "@/lib/types";

export function queryPackageGraph(limit = 2000): PackageGraphEdge[] {
  const db = getDb();
  const stmt = db.prepare(
    `SELECT source, target, weight
     FROM dashboard_package_graph
     ORDER BY weight DESC
     LIMIT ?`,
  );
  return stmt.all(limit) as PackageGraphEdge[];
}

export function queryFileHeatmapByPackage(
  pkg: string,
  limit = 30,
): FileHeatmapRow[] {
  const db = getDb();
  const stmt = db.prepare(
    `SELECT file, package, function_count, total_loc, total_complexity, max_complexity, avg_complexity, finding_count, hotspot_score
     FROM dashboard_file_heatmap
     WHERE package = ?
     ORDER BY hotspot_score DESC
     LIMIT ?`,
  );
  return stmt.all(pkg, limit) as FileHeatmapRow[];
}

export function querySource(file: string): { file: string; content: string } {
  const db = getDb();
  const stmt = db.prepare(`SELECT file, content FROM sources WHERE file = ?`);
  const row = stmt.get(file) as { file: string; content: string } | undefined;
  if (!row) throw new Error(`Source not found: ${file}`);
  return row;
}

export function queryFunctionDetail(id: string): FunctionDetail {
  const db = getDb();
  const stmt = db.prepare(
    `SELECT *
     FROM dashboard_function_detail
     WHERE function_id = ?`,
  );
  const row = stmt.get(id) as FunctionDetail | undefined;
  if (!row) throw new Error(`Function not found: ${id}`);
  return row;
}

export function querySymbolSearch(pattern: string): SymbolIndexRow[] {
  const db = getDb();
  const p = pattern.includes("%") ? pattern : `%${pattern}%`;
  const stmt = db.prepare(
    `SELECT id, name, kind, package, file, line
     FROM symbol_index
     WHERE name LIKE ?
     ORDER BY kind, name
     LIMIT 50`,
  );
  return stmt.all(p) as SymbolIndexRow[];
}

// ── Built-in queries table ────────────────────────────────────────────────────

export type BuiltinQuery = { name: string; description: string; sql: string };

export function queryBuiltinQueries(): BuiltinQuery[] {
  const db = getDb();
  try {
    // Try the most common column layout first
    return db
      .prepare("SELECT name, description, sql FROM queries ORDER BY name LIMIT 100")
      .all() as BuiltinQuery[];
  } catch {
    try {
      // Some generators use 'query' instead of 'sql'
      return db
        .prepare("SELECT name, description, query as sql FROM queries ORDER BY name LIMIT 100")
        .all() as BuiltinQuery[];
    } catch {
      return [];
    }
  }
}

// ── Call-graph BFS via raw cpg_edges ─────────────────────────────────────────
// Probes the actual column names because they vary across CPG generator versions.

type EdgeSchema = {
  srcCol: string;
  dstCol: string;
  kindCol: string;
  callKind: string;
};

function probeCpgEdgeSchema(): EdgeSchema | null {
  const db = getDb();
  try {
    const info = db
      .prepare("PRAGMA table_info(cpg_edges)")
      .all() as { name: string }[];
    if (info.length === 0) return null;

    const cols = new Set(info.map((c) => c.name));
    const srcCol = ["source_id", "src_id", "from_id", "source", "src"].find(
      (c) => cols.has(c),
    );
    const dstCol = ["target_id", "dst_id", "to_id", "target", "dst"].find(
      (c) => cols.has(c),
    );
    const kindCol = ["kind", "type", "edge_type", "label", "rel_type"].find(
      (c) => cols.has(c),
    );
    if (!srcCol || !dstCol || !kindCol) return null;

    // Find the string value used for call edges
    const kindRows = db
      .prepare(`SELECT DISTINCT ${kindCol} FROM cpg_edges LIMIT 50`)
      .all() as Record<string, string>[];
    const callKind = kindRows
      .map((r) => r[kindCol])
      .find((k) => k && /call/i.test(k));
    if (!callKind) return null;

    return { srcCol, dstCol, kindCol, callKind };
  } catch {
    return null;
  }
}

// Cache schema probe result (it never changes within a process)
let _edgeSchema: EdgeSchema | null | undefined = undefined;
function getEdgeSchema(): EdgeSchema | null {
  if (_edgeSchema === undefined) _edgeSchema = probeCpgEdgeSchema();
  return _edgeSchema;
}

function bfsCallGraph(rootId: string): CallGraphData | null {
  const schema = getEdgeSchema();
  if (!schema) return null;

  const db = getDb();
  const { srcCol, dstCol, kindCol, callKind } = schema;

  try {
    // Callees: recursive BFS following outgoing call edges (up to 2 hops)
    const calleeRows = db
      .prepare(
        `WITH RECURSIVE callee_bfs(id, depth) AS (
           VALUES(?, 0)
           UNION
           SELECT e.${dstCol}, callee_bfs.depth + 1
           FROM cpg_edges e JOIN callee_bfs ON e.${srcCol} = callee_bfs.id
           WHERE e.${kindCol} = ? AND callee_bfs.depth < 2
         )
         SELECT id, MIN(depth) as depth FROM callee_bfs GROUP BY id LIMIT 35`,
      )
      .all(rootId, callKind) as { id: string; depth: number }[];

    // Callers: only 1 hop inward (caller BFS explodes too quickly)
    const callerRows = db
      .prepare(
        `SELECT DISTINCT ${srcCol} as id FROM cpg_edges
         WHERE ${dstCol} = ? AND ${kindCol} = ? LIMIT 15`,
      )
      .all(rootId, callKind) as { id: string }[];

    const allIds = new Set<string>([rootId]);
    for (const r of calleeRows) allIds.add(String(r.id));
    for (const r of callerRows) allIds.add(String(r.id));

    if (allIds.size <= 1) return null; // no neighbours – fall back to name-based

    // Metadata join
    const ph = Array.from(allIds).map(() => "?").join(",");
    const meta = db
      .prepare(
        `SELECT s.id, s.name, s.package, COALESCE(d.complexity, 1) as complexity
         FROM symbol_index s
         LEFT JOIN dashboard_function_detail d ON d.function_id = s.id
         WHERE s.id IN (${ph})`,
      )
      .all(...Array.from(allIds)) as {
        id: string;
        name: string;
        package: string | null;
        complexity: number;
      }[];

    const metaMap = new Map(meta.map((m) => [String(m.id), m]));
    const calleeDepth = new Map(
      calleeRows.map((r) => [String(r.id), r.depth]),
    );

    // Build node list
    const nodes: CallGraphNode[] = [];

    const centerMeta = metaMap.get(rootId);
    nodes.push({
      id: rootId,
      name: centerMeta?.name ?? `fn_${rootId}`,
      package: centerMeta?.package ?? null,
      complexity: centerMeta?.complexity ?? 1,
      role: "center",
      depth: 0,
    });

    for (const r of calleeRows) {
      const id = String(r.id);
      if (id === rootId) continue;
      const m = metaMap.get(id);
      nodes.push({
        id,
        name: m?.name ?? `fn_${id}`,
        package: m?.package ?? null,
        complexity: m?.complexity ?? 1,
        role: "callee",
        depth: r.depth,
      });
    }

    for (const r of callerRows) {
      const id = String(r.id);
      if (id === rootId || calleeDepth.has(id)) continue;
      const m = metaMap.get(id);
      nodes.push({
        id,
        name: m?.name ?? `fn_${id}`,
        package: m?.package ?? null,
        complexity: m?.complexity ?? 1,
        role: "caller",
        depth: 1,
      });
    }

    // Edges between collected nodes
    const nodeIds = nodes.map((n) => n.id);
    const eph = nodeIds.map(() => "?").join(",");
    const edgeRows = db
      .prepare(
        `SELECT ${srcCol} as source, ${dstCol} as target FROM cpg_edges
         WHERE ${kindCol} = ?
           AND ${srcCol} IN (${eph})
           AND ${dstCol} IN (${eph})`,
      )
      .all(callKind, ...nodeIds, ...nodeIds) as {
        source: string;
        target: string;
      }[];

    return {
      nodes,
      edges: edgeRows.map((e) => ({
        source: String(e.source),
        target: String(e.target),
      })),
    };
  } catch (err) {
    console.warn("[callGraph BFS] error, falling back:", err);
    return null;
  }
}

// ── Name-based 1-hop fallback (original approach) ────────────────────────────

function nameBasedCallGraph(id: string, center: FunctionDetail): CallGraphData {
  const db = getDb();

  const parse = (s: string | null) =>
    s ? String(s).split(",").map((x) => x.trim()).filter(Boolean) : [];

  const callerNames = parse(center.callers).slice(0, 20);
  const calleeNames = parse(center.callees).slice(0, 20);
  const allNames = [...new Set([...callerNames, ...calleeNames])];

  const centerNode: CallGraphNode = {
    id,
    name: center.name,
    package: center.package,
    complexity: center.complexity,
    role: "center",
    depth: 0,
  };

  if (allNames.length === 0) return { nodes: [centerNode], edges: [] };

  type Row = { id: string; name: string; package: string | null };
  const resolveRows = (names: string[]): Row[] => {
    if (names.length === 0) return [];
    const ph = names.map(() => "?").join(",");
    return db
      .prepare(
        `SELECT id, name, package FROM symbol_index
         WHERE name IN (${ph}) AND kind = 'function' LIMIT 60`,
      )
      .all(...names) as Row[];
  };

  const exactRows = resolveRows(allNames);
  const nameToRow = new Map<string, Row>(exactRows.map((r) => [r.name, r]));

  const unresolved = allNames.filter(
    (n) => !nameToRow.has(n) && n.includes("."),
  );
  if (unresolved.length > 0) {
    const shortNames = [
      ...new Set(unresolved.map((n) => n.split(".").at(-1) ?? n)),
    ];
    const shortRows = resolveRows(shortNames);
    for (const row of shortRows) {
      const orig = unresolved.find(
        (n) => n === row.name || n.endsWith(`.${row.name}`),
      );
      if (orig && !nameToRow.has(orig)) nameToRow.set(orig, row);
    }
  }

  const extraNodes: CallGraphNode[] = [];
  const edges: { source: string; target: string }[] = [];
  const seen = new Set([id]);

  for (const name of callerNames) {
    const row = nameToRow.get(name);
    if (!row || seen.has(row.id)) continue;
    seen.add(row.id);
    extraNodes.push({
      id: row.id,
      name: row.name,
      package: row.package,
      complexity: 0,
      role: "caller",
      depth: 1,
    });
    edges.push({ source: row.id, target: id });
  }

  for (const name of calleeNames) {
    const row = nameToRow.get(name);
    if (!row || seen.has(row.id)) continue;
    seen.add(row.id);
    extraNodes.push({
      id: row.id,
      name: row.name,
      package: row.package,
      complexity: 0,
      role: "callee",
      depth: 1,
    });
    edges.push({ source: id, target: row.id });
  }

  return { nodes: [centerNode, ...extraNodes], edges };
}

// ── Package drill-down: top functions by complexity ───────────────────────────

export function queryFunctionsByPackage(pkg: string, limit = 15): FunctionDetail[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM dashboard_function_detail WHERE package = ? ORDER BY complexity DESC LIMIT ?`,
    )
    .all(pkg, limit) as FunctionDetail[];
}

// ── Package node sizing: complexity from dashboard_package_treemap ────────────

export function queryPackageComplexity(): Record<string, number> {
  const db = getDb();
  try {
    const info = db
      .prepare("PRAGMA table_info(dashboard_package_treemap)")
      .all() as { name: string }[];
    if (info.length === 0) return {};
    const cols = new Set(info.map((c) => c.name));
    const pkgCol = ["package", "name", "pkg"].find((c) => cols.has(c));
    const cxCol = ["total_complexity", "complexity", "avg_complexity", "max_complexity"].find(
      (c) => cols.has(c),
    );
    if (!pkgCol || !cxCol) return {};
    const rows = db
      .prepare(
        `SELECT ${pkgCol} as pkg, ${cxCol} as cx FROM dashboard_package_treemap LIMIT 500`,
      )
      .all() as { pkg: string; cx: number }[];
    return Object.fromEntries(rows.map((r) => [r.pkg, r.cx]));
  } catch {
    return {};
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

export function queryCallGraph(id: string): CallGraphData {
  const db = getDb();

  const center = db
    .prepare(`SELECT * FROM dashboard_function_detail WHERE function_id = ?`)
    .get(id) as FunctionDetail | undefined;
  if (!center) throw new Error(`Function not found: ${id}`);

  // 1. Try real BFS over cpg_edges (multi-hop, ID-based – most accurate)
  const bfs = bfsCallGraph(id);
  if (bfs && bfs.nodes.length > 1) return bfs;

  // 2. Fall back to name-based 1-hop resolution
  return nameBasedCallGraph(id, center);
}
