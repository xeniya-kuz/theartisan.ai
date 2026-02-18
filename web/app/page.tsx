'use client'

import {useState} from 'react'
import {PackageGraphView} from '@/ui/PackageGraphView'
import {CallGraphPane} from '@/ui/CallGraphPanel'
import {SidePane} from '@/ui/SidePanel'

export default function Page() {
    const [selectedPackage, setSelectedPackage] = useState<string | null>(null)
    // When set, the main pane shows a call graph instead of the package graph
    const [callGraphId, setCallGraphId] = useState<string | null>(null)
    // Function whose detail is previewed in the sidebar (set by call graph navigation)
    const [previewFunctionId, setPreviewFunctionId] = useState<string | null>(null)

    return (
        <div className="app-shell">
            <header className="app-header">
                <span className="app-logo">CPG Explorer</span>
                <span className="app-subtitle">
                    Code Property Graph IDE · Prometheus ecosystem
                </span>
                {callGraphId && (
                    <span
                        className="app-subtitle"
                        style={{
                            marginLeft: 'auto',
                            color: 'rgba(124,58,237,0.9)',
                            fontSize: 11,
                        }}
                    >
                        Call Graph mode
                    </span>
                )}
            </header>
            <div className="app-body">
                <div className="graph-pane">
                    {callGraphId ? (
                        <CallGraphPane
                            functionId={callGraphId}
                            onBack={() => {
                                setCallGraphId(null)
                                setPreviewFunctionId(null)
                            }}
                            onShowSource={setPreviewFunctionId}
                        />
                    ) : (
                        <PackageGraphView
                            onSelectPackage={setSelectedPackage}
                            selectedPackage={selectedPackage}
                        />
                    )}
                </div>
                <SidePane
                    selectedPackage={selectedPackage}
                    onFunctionSelect={setCallGraphId}
                    previewFunctionId={previewFunctionId}
                />
            </div>
        </div>
    )
}
