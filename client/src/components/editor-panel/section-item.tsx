import { useEffect, useRef, useState } from 'react'
import GeneratedTextArea from './generated-textarea'
import ItemTextArea from './item-textarea'
import ProfileEntryFields from './ProfileEntryFields'
import type { Resume } from '../../types/resume'
import type { LocalEntry } from '../../types/editor-panel/local-state'
import {
    generateEntry as apiGenerateEntry,
    getFollowups,
    updateEntry,
    getEntry,
    type LLMGenerationErrorPayload,
} from '../../lib/api'
import { GenerationFeedbackModal } from './GenerationFeedbackModal'
import FollowupModal from './FollowupModal'
import BulletReview from './BulletReview'
import ExamplesPanel from './ExamplesPanel'
import { guideFor } from './guided'
import { useSortable } from '@dnd-kit/sortable'
import { Lightbulb, Trash2, GripHorizontal, Plus, Minus } from 'lucide-react'
import CopyPromptButton from './CopyPromptButton'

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
    const askedFor = useRef('')
    const [followups, setFollowups] = useState<{
        questions: string[]
        text: string
    } | null>(null)
    const [isGenerating, setIsGenerating] = useState(false)
    const [isFitting, setIsFitting] = useState(false)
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

    const handleGenerateClick = async (
        textVal: string,
        fitToLine = true,
        skipFollowups = false
    ) => {
        lastAttempt.current = { text: textVal, fitToLine }
        setIsGenerating(true)
        setGenerateError(false)
        let settled = false
        let pollTimer: ReturnType<typeof setTimeout> | undefined
        const pollForDraft = async () => {
            if (settled) return
            try {
                const draft = await getEntry(resumeId, sectionId, entry.id)
                if (settled) return
                if (draft?.fitting?.status === 'fitting') {
                    setIsFitting(true)
                    onEntryUpdated(draft)
                    onRenderRequest()
                    return
                }
            } catch {
                // The generation request reports any failure to the editor.
            }
            if (!settled) pollTimer = setTimeout(pollForDraft, 2500)
        }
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
            if (fitToLine) pollTimer = setTimeout(pollForDraft, 2500)
            const updated = await apiGenerateEntry(
                resumeId,
                sectionId,
                entry.id,
                fitToLine
            )
            if (updated.generationStatus !== 'done' || updated.content == null) {
                setGenerateError(true)
                setFeedback({
                    status: 409,
                    error: 'generation_incomplete',
                    message: 'Generation ended before saving any content. Your notes are saved. Try again.',
                })
                return
            }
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
            settled = true
            clearTimeout(pollTimer)
            setIsFitting(false)
            setIsGenerating(false)
        }
    }

    const fitting = entry.fitting
    useEffect(() => {
        if (fitting?.status === 'partial') {
            console.warn('[Orbit] Line fitting kept the best available wording', {
                entryId: entry.id,
                reason: fitting.reason,
                code: fitting.error?.code,
            })
        }
    }, [entry.id, fitting])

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
        ? isFitting
            ? 'Fitting lines…'
            : 'Generating...'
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

                    {!isReorderEnabled && !entry.isCollapsed && (
                        <CopyPromptButton
                            sectionKey={sectionKey}
                            variant="editor"
                        />
                    )}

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
                <div className="section-item-inner-card">
                    <ItemTextArea
                        sectionKey={sectionKey}
                        placeholder={placeholder}
                        desc={entry.rawInput}
                        updateDesc={handleUpdateRawInput}
                        onGenerateClicked={(textVal, _density, fitToLine) => {
                            void handleGenerateClick(textVal, fitToLine)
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

                )}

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
                        generatedText={
                            contentAsString ||
                            (profileSection === 'education' ? '[]' : '{}')
                        }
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
                        void handleGenerateClick(text, lastAttempt.current.fitToLine, true)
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
                        void handleGenerateClick(text, lastAttempt.current.fitToLine, true)
                    }}
                />
            )}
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
