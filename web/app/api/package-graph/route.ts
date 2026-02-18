import { queryPackageGraph, queryPackageComplexity } from "@/server/queries";

export const runtime = "nodejs";

export async function GET() {
  try {
    const edges = queryPackageGraph();
    const complexity = queryPackageComplexity();
    return Response.json({ edges, complexity });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}

