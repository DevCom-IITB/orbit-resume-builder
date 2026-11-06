import { useEffect, useState } from 'react'
import styled from 'styled-components'
import PdfCanvas from './PdfCanvas'
import PdfToolbar from './PdfToolbar'

const ViewerContainer = styled.div`
    display: flex;
    flex-direction: column;
    gap: 16px;
    height: 100%;
`

const CanvasContainer = styled.div`
    position: relative;
    flex-grow: 1;
    width: 100%;
    display: flex;
    min-height: 0;
`

const ErrorMessage = styled.div`
    color: #dc2626;
    font-size: 14px;
    font-weight: 500;
    text-align: center;
`

interface ResumeViewerProps {
    pdfUrl: string | null
    latexCode: string | null
    renderStatus: 'idle' | 'loading' | 'success' | 'error'
    isExpanded: boolean
    onToggleExpand: () => void
    /** Used for the download file name, e.g. "Aarav Sharma - Resume". */
    fileName?: string
    onRefresh: () => void
    onShare: () => void
}

export default function ResumeViewer({
    pdfUrl,
    latexCode,
    renderStatus,
    isExpanded,
    onToggleExpand,
    fileName,
    onRefresh,
    onShare,
}: ResumeViewerProps) {
    const baseName =
        (fileName ?? 'Resume')
            .replace(/[^\w\- ]+/g, '')
            .trim()
            .replace(/\s+/g, '_') || 'Resume'
    const [fitMode, setFitMode] = useState<'width' | 'height'>('width')
    const [zoom, setZoom] = useState<number | null>(null)

    const handleZoomIn = () => setZoom((prev) => (prev ? prev + 25 : 125))
    const handleZoomOut = () =>
        setZoom((prev) => (prev ? Math.max(25, prev - 25) : 75))
    const handleFitModeChange = (mode: 'width' | 'height') => {
        setFitMode(mode)
        setZoom(null)
    }

    useEffect(() => {
        return () => {
            if (pdfUrl) URL.revokeObjectURL(pdfUrl)
        }
    }, [pdfUrl])

    const handleDownloadPdf = () => {
        if (!pdfUrl) return alert('Render the resume first!')
        const link = document.createElement('a')
        link.href = pdfUrl
        link.download = `${baseName}.pdf`
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
    }

    const handleCopyLatex = async () => {
        if (!latexCode) return alert('Render the resume first!')
        try {
            await navigator.clipboard.writeText(latexCode)
            alert('LaTeX copied to clipboard!')
        } catch {
            alert('Failed to copy LaTeX to clipboard.')
        }
    }

    const handleDownloadLatex = () => {
        if (!latexCode) return alert('Render the resume first!')
        const blob = new Blob([latexCode], { type: 'text/plain' })
        const tempUrl = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = tempUrl
        link.download = `${baseName}.tex`
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(tempUrl)
    }

    return (
        <ViewerContainer>
            <PdfToolbar
                fitMode={fitMode}
                onFitModeChange={handleFitModeChange}
                onZoomIn={handleZoomIn}
                onZoomOut={handleZoomOut}
                onRefresh={onRefresh}
                isRefreshing={renderStatus === 'loading'}
                isExpanded={isExpanded}
                onToggleExpand={onToggleExpand}
                onShare={onShare}
                onCopyLatex={handleCopyLatex}
                onDownloadPdf={handleDownloadPdf}
                onDownloadLatex={handleDownloadLatex}
            />

            {renderStatus === 'error' && (
                <ErrorMessage>
                    Error rendering PDF. Check the console.
                </ErrorMessage>
            )}

            <CanvasContainer>
                <PdfCanvas
                    url={pdfUrl}
                    isLoading={renderStatus === 'loading'}
                    fitMode={fitMode}
                    zoom={zoom}
                />
            </CanvasContainer>
        </ViewerContainer>
    )
}
