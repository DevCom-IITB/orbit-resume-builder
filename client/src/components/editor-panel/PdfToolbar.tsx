import { useEffect, useRef, useState } from 'react'
import {
    ChevronDown,
    Copy,
    Download,
    FileText,
    Link2,
    Maximize2,
    Minimize2,
    Minus,
    Plus,
    RefreshCw,
} from 'lucide-react'

interface PdfToolbarProps {
    fitMode: 'width' | 'height'
    onFitModeChange: (mode: 'width' | 'height') => void
    onZoomIn: () => void
    onZoomOut: () => void
    onRefresh: () => void
    isRefreshing: boolean
    isExpanded: boolean
    onToggleExpand: () => void
    onShare: () => void
    onCopyLatex: () => void
    onDownloadPdf: () => void
    onDownloadLatex: () => void
}

/** Closes a menu on outside click or Escape. */
function useDismiss(open: boolean, close: () => void) {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (!open) return
        const onDown = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) close()
        }
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
        document.addEventListener('mousedown', onDown)
        document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('mousedown', onDown)
            document.removeEventListener('keydown', onKey)
        }
    }, [open, close])
    return ref
}

export default function PdfToolbar({
    fitMode,
    onFitModeChange,
    onZoomIn,
    onZoomOut,
    onRefresh,
    isRefreshing,
    isExpanded,
    onToggleExpand,
    onShare,
    onCopyLatex,
    onDownloadPdf,
    onDownloadLatex,
}: PdfToolbarProps) {
    const [fitOpen, setFitOpen] = useState(false)
    const [exportOpen, setExportOpen] = useState(false)
    const fitRef = useDismiss(fitOpen, () => setFitOpen(false))
    const exportRef = useDismiss(exportOpen, () => setExportOpen(false))

    const pick = (fn: () => void) => () => {
        setExportOpen(false)
        fn()
    }

    return (
        <div className="rb-toolbar">
            <div className="rb-group" role="group" aria-label="View">
                <button
                    type="button"
                    className="rb-seg"
                    onClick={onZoomOut}
                    title="Zoom out"
                    aria-label="Zoom out"
                >
                    <Minus size={15} />
                </button>
                <div className="rb-menu-wrap" ref={fitRef}>
                    <button
                        type="button"
                        className="rb-seg rb-seg--label"
                        onClick={() => setFitOpen((o) => !o)}
                        aria-haspopup="menu"
                        aria-expanded={fitOpen}
                    >
                        {fitMode === 'width' ? 'Fit width' : 'Fit page'}
                        <ChevronDown size={14} />
                    </button>
                    {fitOpen && (
                        <div className="rb-menu" role="menu">
                            {(['width', 'height'] as const).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    role="menuitem"
                                    className={`rb-menu-item${fitMode === m ? ' is-on' : ''}`}
                                    onClick={() => {
                                        onFitModeChange(m)
                                        setFitOpen(false)
                                    }}
                                >
                                    {m === 'width' ? 'Fit width' : 'Fit page'}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    className="rb-seg"
                    onClick={onZoomIn}
                    title="Zoom in"
                    aria-label="Zoom in"
                >
                    <Plus size={15} />
                </button>
                <button
                    type="button"
                    className="rb-seg"
                    onClick={onToggleExpand}
                    title={isExpanded ? 'Back to split view' : 'Full screen'}
                    aria-label={
                        isExpanded ? 'Back to split view' : 'Full screen'
                    }
                >
                    {isExpanded ? (
                        <Minimize2 size={15} />
                    ) : (
                        <Maximize2 size={15} />
                    )}
                </button>
            </div>

            <button
                type="button"
                className="rb-btn"
                onClick={onRefresh}
                disabled={isRefreshing}
                title="Render the resume again"
            >
                <RefreshCw
                    size={15}
                    className={isRefreshing ? 'rb-spin' : undefined}
                />
                <span>{isRefreshing ? 'Rendering…' : 'Refresh'}</span>
            </button>

            <div className="rb-menu-wrap rb-push" ref={exportRef}>
                <button
                    type="button"
                    className="rb-btn rb-btn--primary"
                    onClick={() => setExportOpen((o) => !o)}
                    aria-haspopup="menu"
                    aria-expanded={exportOpen}
                >
                    <Download size={15} />
                    <span>Share &amp; download</span>
                    <ChevronDown size={14} />
                </button>
                {exportOpen && (
                    <div className="rb-menu rb-menu--right" role="menu">
                        <button
                            type="button"
                            role="menuitem"
                            className="rb-menu-item"
                            onClick={pick(onDownloadPdf)}
                        >
                            <Download size={15} /> Download PDF
                        </button>
                        <button
                            type="button"
                            role="menuitem"
                            className="rb-menu-item"
                            onClick={pick(onDownloadLatex)}
                        >
                            <FileText size={15} /> Download LaTeX source
                        </button>
                        <button
                            type="button"
                            role="menuitem"
                            className="rb-menu-item"
                            onClick={pick(onCopyLatex)}
                        >
                            <Copy size={15} /> Copy LaTeX
                        </button>
                        <div className="rb-menu-sep" />
                        <button
                            type="button"
                            role="menuitem"
                            className="rb-menu-item"
                            onClick={pick(onShare)}
                        >
                            <Link2 size={15} /> Share a review link
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}
