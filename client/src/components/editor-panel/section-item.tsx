import { useRef, useState } from 'react'
import GeneratedTextArea from './generated-textarea'
import ItemTextArea from './item-textarea'
import ProfileEntryFields from './ProfileEntryFields'
import type { Resume } from '../../types/resume'
import type { LocalEntry } from '../../types/editor-panel/local-state'
import {
    generateEntry as apiGenerateEntry,
    updateEntry,
    type LLMGenerationErrorPayload,
} from '../../lib/api'
import { GenerationFeedbackModal } from './GenerationFeedbackModal'
import { useSortable } from '@dnd-kit/sortable'
import { Trash2, GripHorizontal, Plus, Minus } from 'lucide-react'

interface SectionItemProps {
    entry: LocalEntry
    sectionKey: string
    profileDefaults?: Resume['profileDefaults']
    label: string
    placeholder: string
    displayIndex: number
    resumeId: string
    sectionId: string
    isReorderEnabled: boolean
    onToggleCollapse: (entryId: string) => void
    onEntryUpdated: (entry: import('../../types/resume').SectionEntry) => void
    onEntryDelete: (entryId: string) => void
    onRenderRequest: () => void
}

const SectionItem = ({
    entry,
    sectionKey,
    profileDefaults,
    label,
    placeholder,
    displayIndex,
    resumeId,
    sectionId,
    isReorderEnabled,
    onToggleCollapse,
    onEntryUpdated,
    onEntryDelete,
    onRenderRequest,
}: SectionItemProps) => {
    const [isGenerating, setIsGenerating] = useState(false)
    const [generateError, setGenerateError] = useState(false)
    const [feedback, setFeedback] = useState<LLMGenerationErrorPayload | null>(
        null
    )
    const lastAttempt = useRef({ text: entry.rawInput, fitToLine: true })
    const [lastGeneratedInput, setLastGeneratedInput] = useState(
        entry.generationStatus === 'done' && entry.content != null
            ? entry.rawInput
            : ''
    )

    const { attributes, listeners, setNodeRef, transform, transition } =
        useSortable({
            id: entry.id,
            disabled: !isReorderEnabled,
        })

    const contentAsString =
        entry.content != null ? JSON.stringify(entry.content, null, 2) : ''

    // Debounced raw input save (fire-and-forget; does not update parent state)
    const handleUpdateRawInput = (rawInput: string) => {
        updateEntry(resumeId, sectionId, entry.id, { rawInput }).catch((err) =>
            console.error('[SectionItem] rawInput save failed:', err)
        )
    }

    const handleGenerateClick = async (textVal: string, fitToLine: boolean) => {
        lastAttempt.current = { text: textVal, fitToLine }
        setIsGenerating(true)
        setGenerateError(false)
        try {
            // Flush current rawInput to server before generating
            await updateEntry(resumeId, sectionId, entry.id, {
                rawInput: textVal,
            })
            const updated = await apiGenerateEntry(
                resumeId,
                sectionId,
                entry.id,
                fitToLine
            )
            setLastGeneratedInput(textVal)
            setFeedback(null)
            onEntryUpdated(updated)
            // Generating new content auto-refreshes the PDF preview.
            onRenderRequest()
        } catch (err: unknown) {
            console.error('[SectionItem] Generation failed:', err)
            setGenerateError(true)
            const errorObj = err as {
                payload?: LLMGenerationErrorPayload
                response?: {
                    status?: number
                    data?: {
                        error?: string
                        limit_type?: '30_minute' | 'daily'
                        message?: string
                        retry_after?: number
                        reset_at?: string
                        blocked_until?: string
                        details?: string
                    }
                }
                message?: string
            }
            if (errorObj?.payload) {
                setFeedback(errorObj.payload)
            } else if (errorObj?.response?.data) {
                const resData = errorObj.response.data
                setFeedback({
                    status: errorObj.response.status || 500,
                    error: resData.error || 'generation_failed',
                    limitType: resData.limit_type,
                    message:
                        resData.message ||
                        'Generation failed. Please try again.',
                    retryAfter: resData.retry_after,
                    resetAt: resData.reset_at,
                    blockedUntil: resData.blocked_until,
                    details: resData.details,
                })
            } else {
                setFeedback({
                    status: 500,
                    error: 'network_or_unknown',
                    message:
                        'Could not connect to the generation service. Please check your network and try again.',
                })
            }
        } finally {
            setIsGenerating(false)
        }
    }

    const saveContent = async (content: unknown) => {
        const updated = await updateEntry(resumeId, sectionId, entry.id, {
            content,
        })
        onEntryUpdated(updated)
        onRenderRequest()
    }

    const handleUpdateContent = async (jsonText: string) => {
        try {
            await saveContent(JSON.parse(jsonText))
        } catch (err) {
            console.error('[SectionItem] Content save failed:', err)
            throw err
        }
    }

    const generateStatus = isGenerating
        ? 'loading'
        : generateError
          ? 'error'
          : 'success'
    const generateButtonLabel = isGenerating
        ? 'Generating...'
        : generateError
          ? 'Retry'
          : 'Generate'

    const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim()

    const profileSection =
        sectionKey === 'header' || sectionKey === 'education'
            ? sectionKey
            : null

    return (
        <div
            className={`section-item-card ${entry.isCollapsed ? 'collapsed' : 'expanded'}`}
            ref={setNodeRef}
            style={{
                transform: transform
                    ? `translate3d(0px, ${transform.y}px, 0px)`
                    : undefined,
                transition,
            }}
        >
            <div className="section-item-header">
                <div
                    className="reorder-drag-button"
                    style={{
                        display: isReorderEnabled ? 'flex' : 'none',
                        alignItems: 'center',
                    }}
                >
                    <button
                        className="item-drag-button"
                        {...attributes}
                        {...listeners}
                    >
                        <GripHorizontal className="lucide-icon drag-icon" />
                    </button>
                </div>

                <div className="section-item-title">
                    {label} {displayIndex + 1}
                </div>

                <div
                    className="section-item-controls"
                    data-mode={isReorderEnabled ? 'reorder' : 'normal'}
                >
                    <button
                        className="delete-item-button"
                        style={{
                            display: isReorderEnabled ? 'flex' : 'none',
                            alignItems: 'center',
                        }}
                        onClick={() => onEntryDelete(entry.id)}
                    >
                        <Trash2 className="lucide-icon delete-icon" />
                    </button>

                    <button
                        style={{
                            display: isReorderEnabled ? 'none' : 'flex',
                        }}
                        className="collapse-item-button"
                        onClick={() => {
                            const lastDrag = window.LAST_DND_TIME ?? 0
                            if (Date.now() - lastDrag < 180) return
                            onToggleCollapse(entry.id)
                        }}
                    >
                        {entry.isCollapsed ? (
                            <Plus className="lucide-icon" />
                        ) : (
                            <Minus className="lucide-icon collapse-icon" />
                        )}
                    </button>
                </div>
            </div>

            <div
                className={`item-content-wrapper ${
                    entry.isCollapsed ? 'collapsed' : 'expanded'
                }`}
            >
                {profileSection ? (
                    <div inert={entry.isCollapsed}>
                        <ProfileEntryFields
                            section={profileSection}
                            content={entry.content}
                            defaults={
                                profileSection === 'header' ||
                                displayIndex === 0
                                    ? profileDefaults?.[profileSection]
                                    : undefined
                            }
                            onSave={saveContent}
                        />
                    </div>
                ) : (
                    <>
                        <div className="section-item-inner-card">
                            <ItemTextArea
                                desc={entry.rawInput}
                                placeholder={placeholder}
                                updateDesc={handleUpdateRawInput}
                                onGenerateClicked={(
                                    textVal,
                                    _density,
                                    fitToLine
                                ) => {
                                    void handleGenerateClick(textVal, fitToLine)
                                }}
                                generateStatus={generateStatus}
                                generateButtonLabel={generateButtonLabel}
                                lastGeneratedNormalized={normalizeText(
                                    lastGeneratedInput
                                )}
                            />
                            {generateError && (
                                <div className="error-message">
                                    Generation failed. Please try again.
                                </div>
                            )}
                            {entry.fitting?.status === 'partial' && (
                                <div role="status" className="fitting-warning">
                                    Some lines could not fit when last checked.
                                    Best available wording retained.
                                    {entry.fitting.reason && (
                                        <p>{entry.fitting.reason}</p>
                                    )}
                                    {entry.fitting.error && (
                                        <p>{entry.fitting.error.message}</p>
                                    )}
                                    {entry.fitting.bullets
                                        .filter((b) => b.status === 'unfitted')
                                        .map((b, i) => (
                                            <p key={i}>
                                                {b.text}:{' '}
                                                {b.measurement
                                                    ? `${Math.round(b.measurement.ratio * 100)}% width, ${b.measurement.lines} line(s). `
                                                    : ''}
                                                {b.reason}
                                            </p>
                                        ))}
                                    {entry.fitting.summaries
                                        ?.filter((s) => s.status === 'unfitted')
                                        .map((s, i) => (
                                            <p key={`summary-${i}`}>
                                                Project summary: {s.text}.{' '}
                                                {s.measurement
                                                    ? `${Math.round(s.measurement.ratio * 100)}% width, ${s.measurement.lines} line(s). `
                                                    : ''}
                                                {s.reason}
                                            </p>
                                        ))}
                                </div>
                            )}
                        </div>
                    </>
                )}
                {!entry.isCollapsed && (contentAsString || profileSection) && (
                    <GeneratedTextArea
                        generatedText={
                            contentAsString ||
                            (profileSection === 'education' ? '[]' : '{}')
                        }
                        updateGeneratedText={handleUpdateContent}
                    />
                )}
            </div>

            <GenerationFeedbackModal
                feedback={feedback}
                onClose={() => setFeedback(null)}
                onRetry={() => {
                    setFeedback(null)
                    void handleGenerateClick(
                        lastAttempt.current.text,
                        lastAttempt.current.fitToLine
                    )
                }}
                onEditInput={() => {
                    setFeedback(null)
                }}
            />
        </div>
    )
}

export default SectionItem
