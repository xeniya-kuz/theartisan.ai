export type PackageGraphEdge = {
  source: string;
  target: string;
  weight: number;
};

export type FileHeatmapRow = {
  file: string;
  package: string | null;
  function_count: number;
  total_loc: number;
  total_complexity: number;
  max_complexity: number;
  avg_complexity: number;
  finding_count: number;
  hotspot_score: number;
};

export type FunctionDetail = {
  function_id: string;
  name: string;
  package: string | null;
  file: string | null;
  line: number | null;
  end_line: number | null;
  signature: string | null;
  complexity: number;
  loc: number;
  fan_in: number;
  fan_out: number;
  num_params: number;
  num_locals: number;
  num_calls: number;
  num_branches: number;
  num_returns: number;
  finding_count: number;
  callers: string | null;
  callees: string | null;
};

export type SymbolIndexRow = {
  id: string;
  name: string;
  kind: string;
  package: string | null;
  file: string | null;
  line: number | null;
};

export type CallGraphNode = {
  id: string;
  name: string;
  package: string | null;
  complexity: number;
  role: "center" | "caller" | "callee";
  depth?: number; // BFS depth from center (0 = center, 1 = direct neighbour, 2 = two hops)
};

export type CallGraphData = {
  nodes: CallGraphNode[];
  edges: { source: string; target: string }[];
};

