import { useEffect, useRef, useState } from 'react'
import type { PointDensity } from '../../types/editor-panel/pointdensity'
import { createPortal } from 'react-dom'
import GuidedQuestions from './GuidedQuestions'
import { guideFor } from './guided'

interface SpeechRecLike {
    lang: string
    continuous: boolean
    interimResults: boolean
    onresult: (ev: {
        resultIndex: number
        results: ArrayLike<ArrayLike<{ transcript: string }>>
    }) => void
    onend: () => void
    onerror: () => void
    start: () => void
    stop: () => void
}

interface ItemTextAreaProps {
    desc: string
    placeholder: string
    lastGeneratedNormalized: string
    updateDesc: (updatedDesc: string) => void
    // FIX: Add density to the accepted arguments!
    onGenerateClicked: (
        textVal: string,
        density: PointDensity,
        fitToLine: boolean
    ) => void
    generateStatus: 'loading' | 'success' | 'error'
    generateButtonLabel: string
    sectionKey?: string
}

const ItemTextArea = ({
    desc = '',
    placeholder,
    lastGeneratedNormalized,
    updateDesc,
    onGenerateClicked,
    generateStatus,
    generateButtonLabel,
    sectionKey,
}: ItemTextAreaProps) => {
    const guide = guideFor(sectionKey)
    const [textVal, setTextVal] = useState(desc)

    const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim()

    const hasMeaningfulChanges =
        normalizeText(textVal) !== lastGeneratedNormalized

    const timeoutRef = useRef<number | null>(null)

    const textareaRef = useRef<HTMLTextAreaElement | null>(null)

    // The density selector slider was removed from the UI; density is fixed.
    const density: PointDensity = 'concise'

    const [isFitToLineEnabled, setFitToLineEnabled] = useState(true)

    const [showFitToLineModal, setShowFitToLineModal] = useState(false)

    // Voice dictation through the browser's speech recognition, where it exists.
    const [listening, setListening] = useState(false)
    const recognitionRef = useRef<{ stop: () => void } | null>(null)
    const SpeechRec =
        (
            window as unknown as {
                SpeechRecognition?: new () => SpeechRecLike
                webkitSpeechRecognition?: new () => SpeechRecLike
            }
        ).SpeechRecognition ??
        (
            window as unknown as {
                webkitSpeechRecognition?: new () => SpeechRecLike
            }
        ).webkitSpeechRecognition

    const toggleDictation = () => {
        if (!SpeechRec) return
        if (listening) {
            recognitionRef.current?.stop()
            return
        }
        const rec = new SpeechRec()
        rec.lang = 'en-IN'
        rec.continuous = true
        rec.interimResults = false
        rec.onresult = (ev) => {
            const said = Array.from(
                { length: ev.results.length - ev.resultIndex },
                (_, k) => ev.results[ev.resultIndex + k][0].transcript
            ).join(' ')
            setTextVal((prev) =>
                prev ? `${prev.trimEnd()} ${said.trim()}` : said.trim()
            )
        }
        rec.onend = () => setListening(false)
        rec.onerror = () => setListening(false)
        recognitionRef.current = rec
        setListening(true)
        rec.start()
    }

    useEffect(() => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current)

        if (textVal === desc || generateStatus === 'loading') return

        timeoutRef.current = setTimeout(() => {
            updateDesc(textVal)
        }, 2000)

        return () => {
            if (timeoutRef.current) clearTimeout(timeoutRef.current)
        }
    }, [desc, generateStatus, textVal, updateDesc])

    useEffect(() => {
        setTextVal(desc)
    }, [desc])

    useEffect(() => {
        const textarea = textareaRef.current

        if (!textarea) return

        textarea.style.height = 'auto'

        textarea.style.height = `${Math.min(
            textarea.scrollHeight,
            parseFloat(getComputedStyle(document.documentElement).fontSize) * 12
        )}px`

        textarea.style.overflowY =
            textarea.scrollHeight > textarea.clientHeight ? 'auto' : 'hidden'
    }, [textVal])

    return (
        <div className="item-textarea-container">
            {guide && textVal.trim() === '' && (
                <GuidedQuestions guide={guide} onApply={setTextVal} />
            )}
            <div
                className="text-area-div"
                style={{
                    width: '100%',
                    minWidth: 0,
                }}
            >
                <textarea
                    ref={textareaRef}
                    className="item-description-textarea"
                    value={textVal}
                    placeholder={
                        placeholder || 'Add details for this section...'
                    }
                    onChange={(event) => {
                        setTextVal(event.target.value)
                    }}
                />
            </div>

            <div className="qol-buttons">
                {SpeechRec && (
                    <button
                        type="button"
                        className="dictate-button"
                        aria-pressed={listening}
                        onClick={toggleDictation}
                        title="Speak instead of typing"
                    >
                        {listening ? 'Stop dictating' : 'Dictate'}
                    </button>
                )}
                <button
                    className={`fit-to-line-button ${
                        isFitToLineEnabled ? 'enabled' : 'disabled'
                    }`}
                    onClick={() => {
                        if (isFitToLineEnabled) {
                            setShowFitToLineModal(true)
                            return
                        }

                        setFitToLineEnabled(true)
                    }}
                >
                    Fit To Line
                </button>

                <div className="generate-button-div">
                    <button
                        className={`generate-text-button ${
                            !hasMeaningfulChanges &&
                            generateButtonLabel === 'Generate'
                                ? 'generated-state'
                                : ''
                        }`}
                        disabled={
                            generateStatus === 'loading' ||
                            normalizeText(textVal) === '' ||
                            (!hasMeaningfulChanges &&
                                generateButtonLabel === 'Generate')
                        }
                        onClick={() => {
                            if (timeoutRef.current) clearTimeout(timeoutRef.current)
                            const cleanedText = textVal.replace(
                                /\n\s*\n+/g,
                                '\n\n'
                            )
                            onGenerateClicked(
                                cleanedText,
                                density,
                                isFitToLineEnabled
                            )
                        }}
                    >
                        {generateButtonLabel}
                        {generateStatus === 'loading' && (
                            <span
                                className="generate-spinner"
                                aria-hidden="true"
                            />
                        )}
                    </button>
                </div>
            </div>
            {showFitToLineModal &&
                createPortal(
                    <div className="fit-to-line-modal-overlay">
                        <div className="fit-to-line-modal">
                            <div className="fit-to-line-modal-content">
                                <div className="fit-to-line-modal-message">
                                    <h3>
                                        Editing the text would lead to uneven
                                        white spaces
                                    </h3>
                                </div>
                                <div className="fit-to-line-modal-icon" />
                            </div>

                            <div className="fit-to-line-modal-actions">
                                <button
                                    className="fit-to-line-cancel"
                                    onClick={() => {
                                        setShowFitToLineModal(false)
                                    }}
                                >
                                    Cancel
                                </button>

                                <button
                                    className="fit-to-line-confirm"
                                    onClick={() => {
                                        setFitToLineEnabled(false)
                                        setShowFitToLineModal(false)
                                    }}
                                >
                                    Continue anyway
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    )
}
export default ItemTextArea
