import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import EditorPanel from './components/editor-panel/editor-layout'
import ResumeViewer from './components/editor-panel/ResumeViewer'
import { getResume, patchResume, renderResume } from './lib/api'
import type { Resume } from './types/resume'

/** Prefer the server's explanation: it names the actual setup problem. */
function describeRenderError(err: unknown): string {
    const detail = (
        err as { response?: { data?: { error?: string } } } | undefined
    )?.response?.data?.error
    return detail || 'Could not render the PDF. Check the server logs.'
}

function App() {
    const { resumeId } = useParams()

    const [resume, setResume] = useState<Resume | null>(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)

    const [isViewerExpanded, setIsViewerExpanded] = useState(false)
    const [renderStatus, setRenderStatus] = useState<
        'idle' | 'loading' | 'success' | 'error'
    >('idle')
    const [pdfUrl, setPdfUrl] = useState<string | null>(null)
    const [latexCode, setLatexCode] = useState<string | null>(null)
    const [renderError, setRenderError] = useState<string | null>(null)
    const pdfUrlRef = useRef<string | null>(null)

    useEffect(() => {
        if (!resumeId) {
            setLoading(false)
            return
        }

        let cancelled = false
        setLoading(true)
        setLoadError(null)
        ;(async () => {
            try {
                const data = await getResume(resumeId)
                if (!cancelled) setResume(data)
            } catch (err) {
                console.error('[Editor] Failed to load resume:', err)
                if (!cancelled) setLoadError('Could not load resume.')
            } finally {
                if (!cancelled) setLoading(false)
            }
        })()

        return () => {
            cancelled = true
        }
    }, [resumeId])

    // Release the last preview when leaving the editor.
    useEffect(() => {
        return () => {
            if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
            pdfUrlRef.current = null
        }
    }, [])

    const handleTitleSave = async (title: string) => {
        if (!resumeId) return
        await patchResume(resumeId, { title })
        // Only update title in local state to avoid re-initializing editor sections
        setResume((prev) => (prev ? { ...prev, title } : prev))
    }

    const handleRenderRequest = useCallback(async () => {
        if (!resumeId) return
        setRenderStatus('loading')
        setRenderError(null)
        try {
            const result = await renderResume(resumeId)
            // Release the previous preview before swapping it out. Holding it
            // in a ref keeps this callback stable, so the auto-render effect
            // below does not re-fire on every render.
            if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
            pdfUrlRef.current = result.pdfUrl
            setPdfUrl(result.pdfUrl)
            setLatexCode(result.latexCode)
            setRenderStatus('success')
        } catch (err) {
            console.error('[App] Render failed:', err)
            setRenderError(describeRenderError(err))
            setRenderStatus('error')
        }
    }, [resumeId])

    // Opening a saved resume should show it, not an empty pane. Only worth a
    // render call if some entry has actually been generated; the PDF would
    // otherwise come back blank.
    useEffect(() => {
        if (!resume) return
        const hasContent = resume.sections.some((section) =>
            section.entries.some((entry) => entry.generationStatus === 'done')
        )
        if (hasContent) void handleRenderRequest()
    }, [resume?.id, handleRenderRequest]) // eslint-disable-line react-hooks/exhaustive-deps

    if (!resumeId) {
        return <Navigate to="/home" replace />
    }

    if (loading) {
        return (
            <div className="app-shell">
                <div
                    className="card"
                    style={{ textAlign: 'center', marginTop: '20vh' }}
                >
                    <h2>Loading resume…</h2>
                </div>
            </div>
        )
    }

    if (loadError || !resume) {
        return (
            <div className="app-shell">
                <div
                    className="card"
                    style={{ textAlign: 'center', marginTop: '20vh' }}
                >
                    <h2>{loadError ?? 'Resume not found'}</h2>
                </div>
            </div>
        )
    }

    return (
        <div
            className="editor-page"
            style={{
                display: 'flex',
                gap: '16px',
                height: '100vh',
                overflow: 'hidden',
            }}
        >
            {!isViewerExpanded && (
                <div className="editor-pane">
                    <EditorPanel
                        resume={resume}
                        onTitleSave={handleTitleSave}
                        onRenderRequest={handleRenderRequest}
                    />
                </div>
            )}

            <div className="viewer-pane" style={{ flex: 1 }}>
                <ResumeViewer
                    pdfUrl={pdfUrl}
                    latexCode={latexCode}
                    renderStatus={renderStatus}
                    renderError={renderError}
                    onRefresh={handleRenderRequest}
                    isExpanded={isViewerExpanded}
                    onToggleExpand={() =>
                        setIsViewerExpanded(!isViewerExpanded)
                    }
                />
            </div>
        </div>
    )
}

export default App
