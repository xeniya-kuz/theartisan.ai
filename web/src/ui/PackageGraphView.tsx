"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useNodesState,
} from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import { useEffect, useMemo, useState } from "react";
import type { PackageGraphEdge } from "@/lib/types";

type PackageGraphResponse = { edges: PackageGraphEdge[]; complexity?: Record<string, number>; error?: string };

type Props = {
  onSelectPackage: (pkg: string) => void;
  selectedPackage: string | null;
};

// Golden-ratio spiral initial positions + force-directed simulation.
// Returns {id → {x, y}} map.
function forceLayout(
  ids: string[],
  links: Array<[string, string]>,
): Map<string, { x: number; y: number }> {
  const n = ids.length;
  if (n === 0) return new Map();

  // Golden angle spiral — uniform, non-repeating spread
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const spread = 50;
  const pos = new Map<string, { x: number; y: number }>();
  for (let i = 0; i < n; i++) {
    const r = spread * Math.sqrt(i + 1);
    const theta = i * goldenAngle;
    pos.set(ids[i], { x: r * Math.cos(theta), y: r * Math.sin(theta) });
  }

  const vel = new Map<string, { x: number; y: number }>();
  for (const id of ids) vel.set(id, { x: 0, y: 0 });

  const REPULSION = 8000;
  const SPRING_LEN = 110;
  const SPRING_K = 0.05;
  const DAMPING = 0.82;
  const ITER = 100;

  for (let iter = 0; iter < ITER; iter++) {
    const force = new Map<string, { x: number; y: number }>();
    for (const id of ids) force.set(id, { x: 0, y: 0 });

    // Node-node repulsion
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = ids[i], b = ids[j];
        const pa = pos.get(a)!;
        const pb = pos.get(b)!;
        const dx = pa.x - pb.x;
        const dy = pa.y - pb.y;
        const dist2 = Math.max(dx * dx + dy * dy, 1);
        const dist = Math.sqrt(dist2);
        const f = REPULSION / dist2;
        const fx = (f * dx) / dist;
        const fy = (f * dy) / dist;
        const fa = force.get(a)!;
        const fb = force.get(b)!;
        fa.x += fx; fa.y += fy;
        fb.x -= fx; fb.y -= fy;
      }
    }

    // Edge spring attraction
    for (const [s, t] of links) {
      const ps = pos.get(s);
      const pt = pos.get(t);
      if (!ps || !pt) continue;
      const dx = pt.x - ps.x;
      const dy = pt.y - ps.y;
      const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 0.1);
      const f = SPRING_K * (dist - SPRING_LEN);
      const fx = (f * dx) / dist;
      const fy = (f * dy) / dist;
      const fs = force.get(s)!;
      const ft = force.get(t)!;
      fs.x += fx; fs.y += fy;
      ft.x -= fx; ft.y -= fy;
    }

    // Integrate
    for (const id of ids) {
      const v = vel.get(id)!;
      const f = force.get(id)!;
      v.x = (v.x + f.x) * DAMPING;
      v.y = (v.y + f.y) * DAMPING;
      const p = pos.get(id)!;
      p.x += v.x;
      p.y += v.y;
    }
  }

  return pos;
}

// Module detection via `includes` — works regardless of full path vs short name
const MODULES: Array<{ key: string; label: string; color: string }> = [
  { key: "prometheus/prometheus", label: "prometheus",    color: "#3b82f6" },
  { key: "client_golang",         label: "client_golang", color: "#10b981" },
  { key: "adapter",               label: "adapter",       color: "#f59e0b" },
  { key: "node_exporter",         label: "node_exporter", color: "#8b5cf6" },
];

function moduleColor(pkg: string): string {
  for (const m of MODULES) {
    if (pkg.includes(m.key)) return m.color;
  }
  return "#6b7280";
}

const prettyLabel = (pkg: string) => pkg.split("/").at(-1) ?? pkg;

export function PackageGraphView({ onSelectPackage, selectedPackage }: Props) {
  const [data, setData] = useState<PackageGraphResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // null = overview (top-25), string = neighbourhood of that package
  const [focusPkg, setFocusPkg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/package-graph");
      const json = (await res.json()) as PackageGraphResponse;
      if (cancelled) return;
      if (!res.ok || json.error) {
        setError(json.error ?? `HTTP ${res.status}`);
        return;
      }
      setData(json);
    })().catch((e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    );
    return () => { cancelled = true; };
  }, []);

  // ── EXPENSIVE: force layout — only reruns when data or focusPkg changes ──────
  const layout = useMemo(() => {
    const allEdges = data?.edges ?? [];

    // Importance = total edge weight per node
    const importance = new Map<string, number>();
    for (const e of allEdges) {
      importance.set(e.source, (importance.get(e.source) ?? 0) + e.weight);
      importance.set(e.target, (importance.get(e.target) ?? 0) + e.weight);
    }

    let visibleIds: string[];
    let visibleEdges: PackageGraphEdge[];

    if (focusPkg) {
      // Neighbourhood: focus node + top-40 neighbours by edge weight.
      // allEdges is already sorted weight DESC, so first N edges involving
      // focusPkg give the strongest connections without any extra sorting.
      const MAX_NEIGHBORS = 40;
      const neighborSet = new Set<string>([focusPkg]);
      for (const e of allEdges) {
        if (neighborSet.size - 1 >= MAX_NEIGHBORS) break;
        if (e.source === focusPkg) neighborSet.add(e.target);
        else if (e.target === focusPkg) neighborSet.add(e.source);
      }
      visibleIds = Array.from(neighborSet);
      visibleEdges = allEdges.filter(
        (e) => neighborSet.has(e.source) && neighborSet.has(e.target),
      );
    } else {
      // Overview: top 25 most-connected packages
      const TOP_N = 25;
      visibleIds = Array.from(importance.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, TOP_N)
        .map(([id]) => id);
      const topSet = new Set(visibleIds);
      visibleEdges = allEdges.filter(
        (e) => topSet.has(e.source) && topSet.has(e.target) && e.weight >= 2,
      );
    }

    // Size metric: prefer dashboard_package_treemap complexity, fall back to edge-weight importance
    const complexityMap = new Map<string, number>(Object.entries(data?.complexity ?? {}));
    const sizeMetric = new Map(
      visibleIds.map((id) => [id, complexityMap.get(id) ?? importance.get(id) ?? 1]),
    );
    const maxSize = Math.max(...Array.from(sizeMetric.values()), 1);

    // Node width scales with label length
    const nodeWidths = new Map(
      visibleIds.map((id) => [id, Math.max(70, prettyLabel(id).length * 7 + 24)]),
    );

    const links: Array<[string, string]> = visibleEdges.map((e) => [e.source, e.target]);
    const posMap = forceLayout(visibleIds, links);

    return { visibleIds, visibleEdges, posMap, importance, sizeMetric, maxSize, nodeWidths };
  }, [data, focusPkg]);

  // ── BASE NODES: positions + fixed styles; only rebuilds when layout changes ──
  const baseNodes = useMemo((): Node[] => {
    const { visibleIds, posMap, sizeMetric, maxSize, nodeWidths } = layout;
    return visibleIds.map((id) => {
      const pos = posMap.get(id) ?? { x: 0, y: 0 };
      const size = sizeMetric.get(id) ?? 1;
      const nodeWidth = nodeWidths.get(id) ?? 80;
      const nodeHeight = 28 + Math.round((size / maxSize) * 10);
      return {
        id,
        data: { label: prettyLabel(id) },
        position: { x: pos.x, y: pos.y },
        style: {
          width: nodeWidth,
          height: nodeHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 8,
          color: "rgba(255,255,255,0.92)",
          fontSize: 11,
          cursor: "pointer",
          whiteSpace: "nowrap" as const,
          overflow: "hidden",
          textOverflow: "ellipsis",
        },
      };
    });
  }, [layout]);

  // Managed by React Flow — preserves dragged positions between re-renders
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(baseNodes);

  // Reset to layout positions when layout changes (new data or neighbourhood)
  useEffect(() => {
    setRfNodes(baseNodes);
  }, [baseNodes, setRfNodes]);

  // ── DISPLAY NODES: overlay selection/search styles without touching positions
  const displayNodes = useMemo((): Node[] => {
    const searchLower = search.trim().toLowerCase();
    return rfNodes.map((n) => {
      const id = n.id;
      const isSelected = selectedPackage === id;
      const isFocus = focusPkg === id;
      const color = moduleColor(id);
      const matchesSearch =
        !searchLower || prettyLabel(id).toLowerCase().includes(searchLower);
      const opacity = searchLower && !matchesSearch ? 0.1 : 1;
      return {
        ...n,
        style: {
          ...n.style,
          border: isSelected || isFocus
            ? `2px solid ${color}`
            : `1px solid ${color}88`,
          background: isSelected || isFocus ? `${color}40` : `${color}22`,
          opacity,
          transition: "opacity 0.15s",
        },
      };
    });
  }, [rfNodes, search, selectedPackage, focusPkg]);

  // ── EDGES ────────────────────────────────────────────────────────────────────
  const edges = useMemo((): Edge[] => {
    const { visibleEdges } = layout;
    return visibleEdges.map((e) => {
      const isAdjacent =
        selectedPackage != null &&
        (e.source === selectedPackage || e.target === selectedPackage);
      const color = moduleColor(e.source);
      return {
        id: `${e.source}→${e.target}`,
        source: e.source,
        target: e.target,
        animated: isAdjacent,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: isAdjacent ? color : "#ffffff33",
          width: 16,
          height: 16,
        },
        style: {
          stroke: isAdjacent ? color : "rgba(255,255,255,0.15)",
          strokeWidth: isAdjacent ? 2 : 1,
        },
      };
    });
  }, [layout, selectedPackage]);

  if (error) {
    return (
      <div style={{ padding: 24, color: "#fca5a5", fontSize: 13 }}>
        Failed to load graph: {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ padding: 24, color: "rgba(255,255,255,0.4)", fontSize: 13 }}>
        Loading package graph…
      </div>
    );
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      {/* Floating search */}
      <input
        className="graph-search"
        placeholder="Filter packages…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {/* Back to overview */}
      {focusPkg && (
        <button className="back-to-overview" onClick={() => setFocusPkg(null)}>
          ← All packages
        </button>
      )}

      {/* Neighbourhood label */}
      {focusPkg && (
        <div className="neighborhood-label">
          <span className="mono">{prettyLabel(focusPkg)}</span>
          {" · "}{displayNodes.length} packages
        </div>
      )}

      {/* Module legend */}
      {!focusPkg && (
        <div className="module-legend">
          {MODULES.map((m) => (
            <span key={m.key} className="legend-item">
              <span className="legend-dot" style={{ background: m.color }} />
              {m.label}
            </span>
          ))}
        </div>
      )}

      {/*
        key forces ReactFlow remount on mode switch → fitView re-runs
        and centres the camera on the new subgraph automatically.
      */}
      <ReactFlow
        key={focusPkg ?? "overview"}
        nodes={displayNodes}
        edges={edges}
        onNodesChange={onNodesChange}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        onNodeClick={(_, n) => {
          const id = String(n.id);
          setFocusPkg(id);
          onSelectPackage(id);
        }}
        nodesDraggable
        nodesConnectable={false}
        edgesFocusable={false}
        minZoom={0.1}
      >
        <Background color="#ffffff06" gap={28} />
        <MiniMap
          zoomable
          pannable
          nodeColor={(n) => moduleColor(String(n.id))}
          style={{ background: "rgba(0,0,0,0.45)" }}
        />
        <Controls />
      </ReactFlow>
    </div>
  );
}
