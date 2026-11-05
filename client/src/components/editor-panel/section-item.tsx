import { useRef, useState } from 'react'
import GeneratedTextArea from './generated-textarea'
import ItemTextArea from './item-textarea'
import type { LocalEntry } from '../../types/editor-panel/local-state'
import {
    generateEntry as apiGenerateEntry,
    getFollowups,
    updateEntry,
    type LLMGenerationErrorPayload,
} from '../../lib/api'
import { GenerationFeedbackModal } from './GenerationFeedbackModal'
import FollowupModal from './FollowupModal'
import BulletReview from './BulletReview'
import ExamplesPanel from './ExamplesPanel'
import { guideFor } from './guided'
import { useSortable } from '@dnd-kit/sortable'
import { Lightbulb, Trash2, GripHorizontal, Plus, Minus } from 'lucide-react'

interface SectionItemProps {
    entry: LocalEntry
    label: string
    displayIndex: number
    resumeId: string
    sectionId: string
    sectionKey?: string
    isReorderEnabled: boolean
    onToggleCollapse: (entryId: string) => void
    onEntryUpdated: (entry: import('../../types/resume').SectionEntry) => void
    onEntryDelete: (entryId: string) => void
    onRenderRequest: () => void
}

const SectionItem = ({
    entry,
    label,
    displayIndex,
    resumeId,
    sectionId,
    sectionKey,
    isReorderEnabled,
    onToggleCollapse,
    onEntryUpdated,
    onEntryDelete,
    onRenderRequest,
}: SectionItemProps) => {
    const askedFor = useRef('')
    const [followups, setFollowups] = useState<{
        questions: string[]
        text: string
    } | null>(null)
    const [isGenerating, setIsGenerating] = useState(false)
    const [generateError, setGenerateError] = useState(false)
    const [feedback, setFeedback] = useState<LLMGenerationErrorPayload | null>(
        null
    )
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

    const handleGenerateClick = async (
        textVal: string,
        skipFollowups = false
    ) => {
        setIsGenerating(true)
        setGenerateError(false)
        try {
            // Ask up to 3 questions once per version of the notes, then write.
            const key = textVal.replace(/\s+/g, ' ').trim()
            if (
                !skipFollowups &&
                guideFor(sectionKey) &&
                askedFor.current !== key
            ) {
                askedFor.current = key
                const questions = await getFollowups(
                    resumeId,
                    sectionId,
                    entry.id,
                    textVal
                )
                if (questions.length > 0) {
                    setFollowups({ questions, text: textVal })
                    setIsGenerating(false)
                    return
                }
            }
            // Flush current rawInput to server before generating
            await updateEntry(resumeId, sectionId, entry.id, {
                rawInput: textVal,
            })
            const updated = await apiGenerateEntry(
                resumeId,
                sectionId,
                entry.id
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

    const handleUpdateContent = async (jsonText: string) => {
        try {
            const parsed = JSON.parse(jsonText)
            const updated = await updateEntry(resumeId, sectionId, entry.id, {
                content: parsed,
            })
            onEntryUpdated(updated)
            // Manual JSON edits also refresh the PDF preview.
            onRenderRequest()
        } catch (err) {
            console.error('[SectionItem] Content save failed:', err)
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
                <div className="section-item-inner-card">
                    <ItemTextArea
                        sectionKey={sectionKey}
                        desc={entry.rawInput}
                        updateDesc={handleUpdateRawInput}
                        onGenerateClicked={(textVal) => {
                            void handleGenerateClick(textVal)
                        }}
                        generateStatus={generateStatus}
                        generateButtonLabel={generateButtonLabel}
                        lastGeneratedNormalized={normalizeText(
                            lastGeneratedInput
                        )}
                    />
                    {[
                        'key_projects',
                        'other_projects',
                        'professional_experience',
                        'positions_of_responsibility',
                    ].includes(sectionKey ?? '') && (
                        <ExamplesPanel
                            resumeId={resumeId}
                            sectionId={sectionId}
                            entryId={entry.id}
                            rawInput={entry.rawInput}
                        />
                    )}
                    {generateError && (
                        <div className="error-message">
                            Generation failed. Please try again.
                        </div>
                    )}
                    {(entry.improvementSuggestion ||
                        entry.improvementExample) && (
                        <div className="resume-improvement-card">
                            <div className="resume-improvement-title">
                                <Lightbulb className="resume-improvement-icon" />
                                Resume improvement suggestion
                            </div>
                            {entry.improvementSuggestion && (
                                <p>
                                    {entry.improvementSuggestion}
                                    {entry.improvementExample && (
                                        <>
                                            <span className="resume-improvement-example">
                                                {' '}
                                                For example,{' '}
                                                {entry.improvementExample}
                                            </span>
                                        </>
                                    )}
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {entry.content != null && !entry.isCollapsed && (
                    <BulletReview
                        resumeId={resumeId}
                        sectionId={sectionId}
                        entryId={entry.id}
                        rawInput={entry.rawInput}
                        content={entry.content}
                        onChange={(c) =>
                            void handleUpdateContent(JSON.stringify(c))
                        }
                    />
                )}

                {!!contentAsString && !entry.isCollapsed && (
                    <GeneratedTextArea
                        generatedText={contentAsString}
                        updateGeneratedText={handleUpdateContent}
                    />
                )}
            </div>

            {followups && (
                <FollowupModal
                    questions={followups.questions}
                    onSkip={() => {
                        const text = followups.text
                        setFollowups(null)
                        void handleGenerateClick(text, true)
                    }}
                    onSubmit={(answers) => {
                        const extra = followups.questions
                            .map((q, i) =>
                                answers[i]?.trim()
                                    ? `${q} ${answers[i].trim()}`
                                    : ''
                            )
                            .filter(Boolean)
                            .join('\n')
                        const text = extra
                            ? `${followups.text.trim()}\n\nExtra details from the student:\n${extra}`
                            : followups.text
                        setFollowups(null)
                        void handleGenerateClick(text, true)
                    }}
                />
            )}
            <GenerationFeedbackModal
                feedback={feedback}
                onClose={() => setFeedback(null)}
                onRetry={() => {
                    setFeedback(null)
                    void handleGenerateClick(entry.rawInput)
                }}
                onEditInput={() => {
                    setFeedback(null)
                }}
            />
        </div>
    )
}

export default SectionItem
