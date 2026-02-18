'use client'

import {useEffect, useState} from 'react'
import type {FileHeatmapRow, FunctionDetail} from '@/lib/types'
import {SymbolSearch} from '@/ui/SymbolSearch'

type Props = {
    selectedPackage: string | null
    onFunctionSelect?: (id: string) => void
    previewFunctionId?: string | null
}

type HeatmapResponse = {rows: FileHeatmapRow[]; error?: string}
type SourceResponse = {file: string; content: string; error?: string}
type FunctionResponse = FunctionDetail & {error?: string}
type BuiltinQuery = {name: string; description: string; sql: string}
type QueriesResponse = {queries: BuiltinQuery[]; error?: string}
type PackageFunctionsResponse = {functions: FunctionDetail[]; error?: string}
type Tab = 'packages' | 'search' | 'db'

export function SidePane({
    selectedPackage,
    onFunctionSelect,
    previewFunctionId,
}: Props) {
    const [tab, setTab] = useState<Tab>('packages')
    const [heatmap, setHeatmap] = useState<FileHeatmapRow[] | null>(null)
    const [selectedFile, setSelectedFile] = useState<string | null>(null)
    const [source, setSource] = useState<SourceResponse | null>(null)
    const [heatmapError, setHeatmapError] = useState<string | null>(null)
    const [sourceError, setSourceError] = useState<string | null>(null)

    // Function detail preview (driven by call graph node clicks)
    const [previewFn, setPreviewFn] = useState<FunctionDetail | null>(null)
    const [previewLoading, setPreviewLoading] = useState(false)

    // Top functions for selected package (Packages tab drill-down)
    const [pkgFunctions, setPkgFunctions] = useState<FunctionDetail[] | null>(null)

    // Built-in queries (Schema/DB tab)
    const [builtinQueries, setBuiltinQueries] = useState<BuiltinQuery[] | null>(null)
    const [expandedQuery, setExpandedQuery] = useState<string | null>(null)

    // Switch to Packages tab automatically when a graph node is clicked
    useEffect(() => {
        if (selectedPackage) setTab('packages')
    }, [selectedPackage])

    useEffect(() => {
        setHeatmap(null)
        setPkgFunctions(null)
        setSelectedFile(null)
        setSource(null)
        setHeatmapError(null)
        if (!selectedPackage) return

        let cancelled = false
        ;(async () => {
            const res = await fetch(
                `/api/file-heatmap?package=${encodeURIComponent(selectedPackage)}`,
            )
            const json = (await res.json()) as HeatmapResponse
            if (cancelled) return
            if (!res.ok || json.error) {
                setHeatmapError(json.error ?? `HTTP ${res.status}`)
                return
            }
            setHeatmap(json.rows)
        })().catch((e: unknown) =>
            setHeatmapError(e instanceof Error ? e.message : String(e)),
        )

        return () => {
            cancelled = true
        }
    }, [selectedPackage])

    // Fetch top functions by complexity for the selected package
    useEffect(() => {
        if (!selectedPackage) return
        let cancelled = false
        fetch(`/api/package-functions?package=${encodeURIComponent(selectedPackage)}`)
            .then((r) => r.json())
            .then((json: PackageFunctionsResponse) => {
                if (cancelled) return
                if (!json.error) setPkgFunctions(json.functions ?? [])
            })
            .catch(() => {/* silent — functions section stays hidden on error */})
        return () => {
            cancelled = true
        }
    }, [selectedPackage])

    useEffect(() => {
        setSource(null)
        setSourceError(null)
        if (!selectedFile) return

        let cancelled = false
        ;(async () => {
            const res = await fetch(
                `/api/source?file=${encodeURIComponent(selectedFile)}`,
            )
            const json = (await res.json()) as SourceResponse
            if (cancelled) return
            if (!res.ok || json.error) {
                setSourceError(json.error ?? `HTTP ${res.status}`)
                return
            }
            setSource(json)
        })().catch((e: unknown) =>
            setSourceError(e instanceof Error ? e.message : String(e)),
        )

        return () => {
            cancelled = true
        }
    }, [selectedFile])

    // Load function detail when the call graph navigates to a new node.
    // Also auto-opens the source file to satisfy spec: "display source code on selection".
    useEffect(() => {
        setPreviewFn(null)
        if (!previewFunctionId) return
        let cancelled = false
        setPreviewLoading(true)
        fetch(`/api/function?id=${encodeURIComponent(previewFunctionId)}`)
            .then((r) => r.json())
            .then((json: FunctionResponse) => {
                if (cancelled) return
                if (!json.error) {
                    setPreviewFn(json)
                    // Automatically open the source file so developers see code immediately
                    if (json.file) setSelectedFile(json.file)
                }
            })
            .catch(() => {/* silent */})
            .finally(() => {
                if (!cancelled) setPreviewLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [previewFunctionId])

    // Lazy-load built-in queries when DB tab is first opened
    useEffect(() => {
        if (tab !== 'db' || builtinQueries !== null) return
        fetch('/api/queries')
            .then((r) => r.json())
            .then((json: QueriesResponse) => {
                setBuiltinQueries(json.queries ?? [])
            })
            .catch(() => setBuiltinQueries([]))
    }, [tab, builtinQueries])

    const shortName = (path: string) => path.split('/').at(-1) ?? path

    return (
        <div className="side-pane">
            <div className="tabs">
                <button
                    className={`tab-btn${tab === 'packages' ? ' active' : ''}`}
                    onClick={() => setTab('packages')}
                >
                    Packages
                </button>
                <button
                    className={`tab-btn${tab === 'search' ? ' active' : ''}`}
                    onClick={() => setTab('search')}
                >
                    Symbol Search
                </button>
                <button
                    className={`tab-btn${tab === 'db' ? ' active' : ''}`}
                    onClick={() => setTab('db')}
                    title="Built-in CPG queries"
                >
                    DB Queries
                </button>
            </div>

            {/* Scrollable main content */}
            <div className="tab-content">
                {/* ── PACKAGES TAB ──────────────────────────────── */}
                {tab === 'packages' && (
                    <>
                        {!selectedPackage ? (
                            <div className="empty-state">
                                <div className="empty-icon">⬡</div>
                                <p>
                                    Click any node in the graph
                                    <br />
                                    to explore a package
                                </p>
                            </div>
                        ) : (
                            <div className="panel">
                                <div className="panel-title">
                                    <h2>Package</h2>
                                    <span className="chip mono">
                                        {selectedPackage.split('/').at(-1)}
                                    </span>
                                </div>

                                <div className="kvs">
                                    <div className="k">Full path</div>
                                    <div
                                        className="v mono"
                                        style={{
                                            fontSize: 11,
                                            wordBreak: 'break-all',
                                        }}
                                    >
                                        {selectedPackage}
                                    </div>
                                </div>

                                {heatmapError && (
                                    <div className="error">{heatmapError}</div>
                                )}

                                {heatmap ? (
                                    <>
                                        <div className="section-label">
                                            Hotspot files — {heatmap.length}
                                        </div>
                                        <ul className="list">
                                            {heatmap.slice(0, 20).map((r) => (
                                                <li
                                                    key={r.file}
                                                    onClick={() =>
                                                        setSelectedFile(r.file)
                                                    }
                                                    style={{
                                                        borderColor:
                                                            selectedFile ===
                                                            r.file
                                                                ? 'rgba(124,58,237,0.7)'
                                                                : undefined,
                                                    }}
                                                >
                                                    <div
                                                        className="mono"
                                                        style={{
                                                            fontSize: 12,
                                                            wordBreak:
                                                                'break-all',
                                                        }}
                                                    >
                                                        {shortName(r.file)}
                                                    </div>
                                                    <div className="stat-row">
                                                        <div className="stat-cell">
                                                            <div className="stat-val">
                                                                {r.hotspot_score}
                                                            </div>
                                                            <div className="stat-lbl">
                                                                hotspot
                                                            </div>
                                                        </div>
                                                        <div className="stat-cell">
                                                            <div className="stat-val">
                                                                {r.total_complexity}
                                                            </div>
                                                            <div className="stat-lbl">
                                                                complex
                                                            </div>
                                                        </div>
                                                        <div className="stat-cell">
                                                            <div className="stat-val">
                                                                {r.total_loc}
                                                            </div>
                                                            <div className="stat-lbl">
                                                                LOC
                                                            </div>
                                                        </div>
                                                        <div className="stat-cell">
                                                            <div className="stat-val">
                                                                {r.finding_count}
                                                            </div>
                                                            <div className="stat-lbl">
                                                                findings
                                                            </div>
                                                        </div>
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    </>
                                ) : !heatmapError ? (
                                    <div
                                        style={{
                                            marginTop: 10,
                                            color: 'var(--muted)',
                                            fontSize: 13,
                                        }}
                                    >
                                        Loading hotspot files…
                                    </div>
                                ) : null}

                                {/* ── Top functions by complexity ── */}
                                {pkgFunctions && pkgFunctions.length > 0 && (
                                    <>
                                        <div className="section-label" style={{marginTop: 16}}>
                                            Top functions — {pkgFunctions.length}
                                        </div>
                                        <ul className="list">
                                            {pkgFunctions.map((fn) => (
                                                <li
                                                    key={fn.function_id}
                                                    onClick={() => onFunctionSelect?.(fn.function_id)}
                                                    title="Open call graph"
                                                >
                                                    <div className="mono" style={{fontSize: 12}}>
                                                        {fn.name}
                                                    </div>
                                                    <div className="stat-row" style={{gridTemplateColumns: 'repeat(3, 1fr)'}}>
                                                        <div className="stat-cell">
                                                            <div className="stat-val">{fn.complexity}</div>
                                                            <div className="stat-lbl">complex</div>
                                                        </div>
                                                        <div className="stat-cell">
                                                            <div className="stat-val">{fn.loc}</div>
                                                            <div className="stat-lbl">LOC</div>
                                                        </div>
                                                        <div className="stat-cell">
                                                            <div className="stat-val">{fn.fan_out}</div>
                                                            <div className="stat-lbl">fan-out</div>
                                                        </div>
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    </>
                                )}
                            </div>
                        )}
                    </>
                )}

                {/* ── SEARCH TAB ──────────────────────────────── */}
                {tab === 'search' && (
                    <SymbolSearch onFunctionSelect={onFunctionSelect} />
                )}

                {/* ── DB QUERIES TAB ──────────────────────────── */}
                {tab === 'db' && (
                    <div className="panel">
                        <div className="panel-title">
                            <h2>Built-in Queries</h2>
                            <span className="chip">
                                {builtinQueries?.length ?? '…'}
                            </span>
                        </div>
                        <div
                            style={{
                                fontSize: 12,
                                color: 'var(--muted)',
                                marginBottom: 12,
                            }}
                        >
                            Ready-made SQL from the{' '}
                            <span className="mono">queries</span> table shipped
                            with the CPG database.
                        </div>

                        {builtinQueries === null && (
                            <div style={{color: 'var(--muted)', fontSize: 13}}>
                                Loading…
                            </div>
                        )}

                        {builtinQueries?.length === 0 && (
                            <div style={{color: 'var(--muted)', fontSize: 13}}>
                                No built-in queries found in this database.
                            </div>
                        )}

                        {builtinQueries && builtinQueries.length > 0 && (
                            <ul className="list" style={{gap: 6}}>
                                {builtinQueries.map((q) => (
                                    <li
                                        key={q.name}
                                        onClick={() =>
                                            setExpandedQuery(
                                                expandedQuery === q.name
                                                    ? null
                                                    : q.name,
                                            )
                                        }
                                        style={{flexDirection: 'column', alignItems: 'flex-start', gap: 4}}
                                    >
                                        <div
                                            className="mono"
                                            style={{fontSize: 12, fontWeight: 600}}
                                        >
                                            {q.name}
                                        </div>
                                        {q.description && (
                                            <div
                                                style={{
                                                    fontSize: 11,
                                                    color: 'var(--muted)',
                                                }}
                                            >
                                                {q.description}
                                            </div>
                                        )}
                                        {expandedQuery === q.name && q.sql && (
                                            <pre
                                                className="code mono"
                                                style={{
                                                    fontSize: 10,
                                                    marginTop: 6,
                                                    padding: '6px 8px',
                                                    background:
                                                        'rgba(0,0,0,0.3)',
                                                    borderRadius: 4,
                                                    whiteSpace: 'pre-wrap',
                                                    wordBreak: 'break-all',
                                                    maxHeight: 160,
                                                    overflow: 'auto',
                                                }}
                                            >
                                                {q.sql}
                                            </pre>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </div>

            {/* ── FUNCTION PREVIEW (only while source not yet open) ─────────── */}
            {previewFunctionId && !selectedFile && (
                <div style={{
                    flexShrink: 0,
                    borderTop: '1px solid var(--border)',
                    background: 'rgba(0,0,0,0.25)',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                }}>
                    <div style={{padding: '10px 14px 4px'}}>
                        <div className="panel-title">
                            <h2>Function</h2>
                        </div>
                    </div>
                    <div style={{padding: '0 14px 14px', overflowY: 'auto', maxHeight: '30vh'}}>
                        {previewLoading && (
                            <div style={{color: 'var(--muted)', fontSize: 13}}>
                                Loading…
                            </div>
                        )}
                        {previewFn && (
                            <FnPreview
                                fn={previewFn}
                                onOpenFile={setSelectedFile}
                            />
                        )}
                    </div>
                </div>
            )}

            {/* ── SOURCE DRAWER (file content + optional function metadata) ─── */}
            {selectedFile && (
                <div className="source-drawer">
                    <div className="source-drawer-header">
                        {/* Compact function metadata strip when source auto-opened by call graph */}
                        {previewFn && (
                            <div style={{
                                padding: '5px 14px',
                                borderBottom: '1px solid var(--border)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                flexWrap: 'wrap' as const,
                            }}>
                                <span className="mono" style={{fontSize: 12, fontWeight: 600}}>
                                    {previewFn.name}
                                </span>
                                <span style={{fontSize: 11, color: 'var(--muted)'}}>
                                    cx {previewFn.complexity} · {previewFn.loc} LOC
                                    · ↑{previewFn.fan_in} ↓{previewFn.fan_out}
                                </span>
                            </div>
                        )}
                        <div
                            className="panel-title"
                            style={{padding: '10px 14px 0'}}
                        >
                            <h2>Source</h2>
                            <div
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                }}
                            >
                                <span
                                    className="mono chip"
                                    style={{
                                        fontSize: 10,
                                        wordBreak: 'break-all',
                                        maxWidth: 220,
                                    }}
                                >
                                    {shortName(selectedFile)}
                                </span>
                                <button
                                    className="back-btn"
                                    onClick={() => setSelectedFile(null)}
                                >
                                    ✕
                                </button>
                            </div>
                        </div>
                    </div>
                    <div className="source-drawer-body">
                        {sourceError && (
                            <div className="error" style={{padding: '0 14px'}}>
                                {sourceError}
                            </div>
                        )}
                        {source ? (
                            <pre
                                className="code mono"
                                style={{
                                    margin: '8px 14px 14px',
                                    maxHeight: 'none',
                                }}
                            >
                                {source.content}
                            </pre>
                        ) : !sourceError ? (
                            <div
                                style={{
                                    padding: '10px 14px',
                                    color: 'var(--muted)',
                                    fontSize: 13,
                                }}
                            >
                                Loading source…
                            </div>
                        ) : null}
                    </div>
                </div>
            )}
        </div>
    )
}

function FnPreview({
    fn,
    onOpenFile,
}: {
    fn: FunctionDetail
    onOpenFile: (file: string) => void
}) {
    return (
        <div>
            <div
                className="mono"
                style={{fontSize: 13, fontWeight: 600, marginBottom: 2}}
            >
                {fn.name}
            </div>
            <div style={{fontSize: 11, color: 'var(--muted)', marginBottom: 10}}>
                {fn.package}
            </div>
            <div className="kvs">
                <div className="k">File</div>
                <div
                    className="v mono"
                    style={{fontSize: 10, wordBreak: 'break-all'}}
                >
                    {fn.file}:{fn.line}
                </div>
                <div className="k">Complexity</div>
                <div className="v">{fn.complexity}</div>
                <div className="k">LOC</div>
                <div className="v">{fn.loc}</div>
                <div className="k">Fan-in / out</div>
                <div className="v">
                    {fn.fan_in} / {fn.fan_out}
                </div>
            </div>
            {fn.file && (
                <button
                    className="back-btn"
                    style={{marginTop: 10, padding: '4px 10px', fontSize: 12}}
                    onClick={() => fn.file && onOpenFile(fn.file)}
                >
                    View source file →
                </button>
            )}
        </div>
    )
}
