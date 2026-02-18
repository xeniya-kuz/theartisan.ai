"use client";

import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useNodesState,
} from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import { useEffect, useMemo, useState } from "react";
import type { CallGraphData, CallGraphNode } from "@/lib/types";

type Props = {
  functionId: string;
  onBack: () => void;
  onShowSource?: (id: string) => void;
};

type FetchState = { data: CallGraphData | null; error: string | null };

// Multi-depth layered layout.
// Callers: y = -depth * Y_GAP  (depth 1 = -200, depth 2 = -400)
// Center:  y = 0
// Callees: y = +depth * Y_GAP
function layoutCallGraph(data: CallGraphData): Map<string, { x: number; y: number }> {
  const posMap = new Map<string, { x: number; y: number }>();
  const center = data.nodes.find((n) => n.role === "center");
  if (!center) return posMap;

  posMap.set(center.id, { x: 0, y: 0 });

  const H_GAP = 170;
  const Y_GAP = 210;

  // Group callers and callees by depth
  const callersByDepth = new Map<number, CallGraphNode[]>();
  const calleesByDepth = new Map<number, CallGraphNode[]>();

  for (const n of data.nodes) {
    if (n.role === "caller") {
      const d = n.depth ?? 1;
      if (!callersByDepth.has(d)) callersByDepth.set(d, []);
      callersByDepth.get(d)!.push(n);
    } else if (n.role === "callee") {
      const d = n.depth ?? 1;
      if (!calleesByDepth.has(d)) calleesByDepth.set(d, []);
      calleesByDepth.get(d)!.push(n);
    }
  }

  for (const [depth, nodes] of callersByDepth) {
    nodes.forEach((n, i) => {
      posMap.set(n.id, {
        x: (i - (nodes.length - 1) / 2) * H_GAP,
        y: -depth * Y_GAP,
      });
    });
  }

  for (const [depth, nodes] of calleesByDepth) {
    nodes.forEach((n, i) => {
      posMap.set(n.id, {
        x: (i - (nodes.length - 1) / 2) * H_GAP,
        y: depth * Y_GAP,
      });
    });
  }

  return posMap;
}

function pkgColor(pkg: string | null): string {
  if (!pkg) return "#6b7280";
  if (pkg.includes("prometheus/prometheus")) return "#3b82f6";
  if (pkg.includes("client_golang")) return "#10b981";
  if (pkg.includes("node_exporter")) return "#8b5cf6";
  if (pkg.includes("adapter")) return "#f59e0b";
  return "#6b7280";
}

export function CallGraphPane({ functionId, onBack, onShowSource }: Props) {
  const [state, setState] = useState<FetchState>({ data: null, error: null });
  // history stack for back-navigation within the call graph
  const [history, setHistory] = useState<string[]>([functionId]);

  // Reset history when the root function changes from outside
  useEffect(() => {
    setHistory([functionId]);
  }, [functionId]);

  const currentId = history[history.length - 1];

  // Notify parent whenever the viewed function changes (for source preview)
  useEffect(() => {
    onShowSource?.(currentId);
  }, [currentId, onShowSource]);

  useEffect(() => {
    setState({ data: null, error: null });
    let cancelled = false;
    fetch(`/api/call-graph?id=${encodeURIComponent(currentId)}`)
      .then((r) => r.json())
      .then((json: CallGraphData & { error?: string }) => {
        if (cancelled) return;
        if (json.error) setState({ data: null, error: json.error });
        else setState({ data: json, error: null });
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setState({
            data: null,
            error: e instanceof Error ? e.message : String(e),
          });
      });
    return () => {
      cancelled = true;
    };
  }, [currentId]);

  const { baseNodes, edges } = useMemo(() => {
    if (!state.data) return { baseNodes: [], edges: [] };
    const posMap = layoutCallGraph(state.data);

    const baseNodes: Node[] = state.data.nodes.map((n) => {
      const pos = posMap.get(n.id) ?? { x: 0, y: 0 };
      const isCenter = n.role === "center";
      const color = pkgColor(n.package);
      const nodeW = Math.max(100, n.name.length * 7 + 28);

      return {
        id: n.id,
        data: { label: n.name },
        position: pos,
        style: {
          width: nodeW,
          height: isCenter ? 46 : 34,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 8,
          border: isCenter ? `2px solid ${color}` : `1px solid ${color}88`,
          background: isCenter ? `${color}40` : `${color}22`,
          color: "rgba(255,255,255,0.92)",
          fontSize: isCenter ? 13 : 11,
          fontWeight: isCenter ? 600 : 400,
          cursor: "pointer",
          whiteSpace: "nowrap" as const,
          overflow: "hidden",
          textOverflow: "ellipsis",
        },
      };
    });

    const edges: Edge[] = state.data.edges.map((e) => ({
      id: `${e.source}→${e.target}`,
      source: e.source,
      target: e.target,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: "#ffffff44",
        width: 14,
        height: 14,
      },
      style: { stroke: "rgba(255,255,255,0.25)", strokeWidth: 1.5 },
    }));

    return { baseNodes, edges };
  }, [state.data]);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(baseNodes);

  useEffect(() => {
    setRfNodes(baseNodes);
  }, [baseNodes, setRfNodes]);

  const canGoBack = history.length > 1;
  const center = state.data?.nodes.find((n) => n.role === "center");
  const callerCount = state.data?.nodes.filter((n) => n.role === "caller").length ?? 0;
  const calleeCount = state.data?.nodes.filter((n) => n.role === "callee").length ?? 0;
  const maxDepth = state.data
    ? Math.max(...state.data.nodes.map((n) => n.depth ?? 1))
    : 1;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      {/* Back to package graph */}
      <button className="back-to-overview" onClick={onBack}>
        ← Package graph
      </button>

      {/* Breadcrumb / info */}
      <div className="neighborhood-label" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {canGoBack && (
          <button
            style={{
              background: "none",
              border: "none",
              color: "var(--muted)",
              cursor: "pointer",
              fontSize: 13,
              padding: 0,
              lineHeight: 1,
            }}
            onClick={() => setHistory((h) => h.slice(0, -1))}
            title="Go back"
          >
            ←
          </button>
        )}
        <span className="mono" style={{ color: "var(--text)" }}>
          {center?.name ?? "…"}
        </span>
        {state.data && (
          <span style={{ fontSize: 11 }}>
            · {callerCount} callers · {calleeCount} callees
            {maxDepth > 1 && ` · ${maxDepth} hops`}
          </span>
        )}
      </div>

      {/* Tier labels */}
      {state.data && callerCount > 0 && (
        <div
          style={{
            position: "absolute",
            top: 52,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10,
            fontSize: 10,
            color: "var(--muted)",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            pointerEvents: "none",
          }}
        >
          callers ↑ &nbsp;&nbsp;&nbsp; callees ↓
        </div>
      )}

      {state.error && (
        <div style={{ padding: 24, color: "#fca5a5", fontSize: 13 }}>
          {state.error}
        </div>
      )}

      {!state.data && !state.error && (
        <div style={{ padding: 24, color: "rgba(255,255,255,0.4)", fontSize: 13 }}>
          Loading call graph…
        </div>
      )}

      {state.data && callerCount === 0 && calleeCount === 0 && (
        <div style={{ padding: "60px 24px", textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
          <div style={{ fontSize: 24, marginBottom: 12, opacity: 0.4 }}>⬡</div>
          No callers or callees found in the index for this function.
        </div>
      )}

      {state.data && (callerCount > 0 || calleeCount > 0) && (
        <ReactFlow
          key={currentId}
          nodes={rfNodes}
          edges={edges}
          onNodesChange={onNodesChange}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          onNodeClick={(_, n) => {
            const id = String(n.id);
            if (id !== currentId) {
              setHistory((h) => [...h, id]);
            }
          }}
          nodesDraggable
          nodesConnectable={false}
          edgesFocusable={false}
          minZoom={0.05}
        >
          <Background color="#ffffff06" gap={28} />
          <Controls />
        </ReactFlow>
      )}
    </div>
  );
}
