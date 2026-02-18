"use client";

import { useEffect, useMemo, useState } from "react";
import type { FunctionDetail, SymbolIndexRow } from "@/lib/types";

type SearchResponse = { rows: SymbolIndexRow[]; error?: string };
type FunctionResponse = FunctionDetail & { error?: string };

type SymbolSearchProps = {
  onFunctionSelect?: (id: string) => void;
};

export function SymbolSearch({ onFunctionSelect }: SymbolSearchProps) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<SymbolIndexRow[] | null>(null);
  const [selected, setSelected] = useState<FunctionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enabled = q.trim().length >= 2;

  useEffect(() => {
    setRows(null);
    setSelected(null);
    setError(null);
    if (!enabled) return;

    const handle = setTimeout(() => {
      let cancelled = false;
      setLoading(true);
      (async () => {
        const res = await fetch(
          `/api/symbol-search?pattern=${encodeURIComponent(q)}`,
        );
        const json = (await res.json()) as SearchResponse;
        if (cancelled) return;
        setLoading(false);
        if (!res.ok || json.error) {
          setError(json.error ?? `HTTP ${res.status}`);
          return;
        }
        setRows(json.rows);
      })().catch((e: unknown) => {
        if (!cancelled) {
          setLoading(false);
          setError(e instanceof Error ? e.message : String(e));
        }
      });

      return () => {
        cancelled = true;
      };
    }, 250);

    return () => clearTimeout(handle);
  }, [q, enabled]);

  const functions = useMemo(
    () => (rows ?? []).filter((r) => r.kind === "function"),
    [rows],
  );

  async function openFunction(id: string) {
    setSelected(null);
    setError(null);
    setLoading(true);
    onFunctionSelect?.(id);
    try {
      const res = await fetch(`/api/function?id=${encodeURIComponent(id)}`);
      const json = (await res.json()) as FunctionResponse;
      if (!res.ok || json.error) {
        setError(json.error ?? `HTTP ${res.status}`);
        return;
      }
      setSelected(json);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="panel">
      <div className="panel-title">
        <h2>Symbol Search</h2>
        {selected ? (
          <button className="back-btn" onClick={() => setSelected(null)}>
            ← Back
          </button>
        ) : (
          <span className="chip">≥ 2 chars</span>
        )}
      </div>

      {/* Search results screen */}
      {!selected && (
        <>
          <input
            className="panel-input"
            placeholder="e.g. Manager, Scrape, New*"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />

          {error && <div className="error">{error}</div>}

          {loading && (
            <div style={{ marginTop: 10, color: "var(--muted)", fontSize: 13 }}>
              Searching…
            </div>
          )}

          {!loading && !enabled && (
            <div className="empty-state" style={{ padding: "24px 0" }}>
              <p>
                Search across ~555 K nodes —
                <br />
                functions, packages, types
              </p>
            </div>
          )}

          {!loading && enabled && rows && functions.length === 0 && (
            <div style={{ marginTop: 10, color: "var(--muted)", fontSize: 13 }}>
              No function symbols found.
            </div>
          )}

          {!loading && functions.length > 0 && (
            <ul className="list">
              {functions.slice(0, 20).map((r) => (
                <li key={r.id} onClick={() => openFunction(r.id)}>
                  <div className="mono" style={{ fontSize: 13 }}>
                    {r.name}
                  </div>
                  <div
                    style={{ marginTop: 4, color: "var(--muted)", fontSize: 12 }}
                  >
                    {r.package} · {r.file}:{r.line}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/* Function detail screen */}
      {selected && <FunctionDetailView fn={selected} />}
    </div>
  );
}

function FunctionDetailView({ fn }: { fn: FunctionDetail }) {
  const callerList = fn.callers
    ? String(fn.callers).split(",").filter(Boolean)
    : [];
  const calleeList = fn.callees
    ? String(fn.callees).split(",").filter(Boolean)
    : [];

  return (
    <div style={{ marginTop: 12 }}>
      <div
        className="mono"
        style={{ fontSize: 15, fontWeight: 600, marginBottom: 2 }}
      >
        {fn.name}
      </div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12 }}>
        {fn.package}
      </div>

      <div className="kvs">
        <div className="k">File</div>
        <div className="v mono" style={{ fontSize: 11, wordBreak: "break-all" }}>
          {fn.file}:{fn.line}
        </div>
        <div className="k">Complexity</div>
        <div className="v">{fn.complexity}</div>
        <div className="k">Lines of code</div>
        <div className="v">{fn.loc}</div>
        <div className="k">Fan-in / out</div>
        <div className="v">
          {fn.fan_in} / {fn.fan_out}
        </div>
      </div>

      {callerList.length > 0 && (
        <>
          <div className="section-label">Callers — {callerList.length}</div>
          <ul className="list">
            {callerList.slice(0, 8).map((c) => (
              <li key={c} className="mono" style={{ fontSize: 12 }}>
                {c.trim()}
              </li>
            ))}
          </ul>
        </>
      )}

      {calleeList.length > 0 && (
        <>
          <div className="section-label">Callees — {calleeList.length}</div>
          <ul className="list">
            {calleeList.slice(0, 8).map((c) => (
              <li key={c} className="mono" style={{ fontSize: 12 }}>
                {c.trim()}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
