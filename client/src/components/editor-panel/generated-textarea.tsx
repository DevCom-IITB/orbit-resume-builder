import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Pencil } from 'lucide-react'

interface GeneratedTextProps {
    generatedText?: string
    updateGeneratedText: (updatedText: string) => Promise<void>
}

const GeneratedTextArea = ({
    generatedText = '',
    updateGeneratedText,
}: GeneratedTextProps) => {
    const outputId = useId()
    const [isExpanded, setExpanded] = useState(false)
    const [genTextVal, setGenTextVal] = useState(generatedText)
    const [isEditAllowed, setEditAllowed] = useState(false)
    const [isSaving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const textareaRef = useRef<HTMLTextAreaElement | null>(null)

    // Keep local state in sync with parent props
    useEffect(() => {
        if (!isEditAllowed) setGenTextVal(generatedText)
    }, [generatedText, isEditAllowed])

    // Auto-resize the textarea based on content
    useEffect(() => {
        const textarea = textareaRef.current
        if (!textarea || !isExpanded) return

        textarea.style.height = 'auto'
        textarea.style.height = `${Math.min(
            textarea.scrollHeight,
            parseFloat(getComputedStyle(document.documentElement).fontSize) * 16
        )}px`

        textarea.style.overflowY =
            textarea.scrollHeight > textarea.clientHeight ? 'auto' : 'hidden'
    }, [genTextVal, isExpanded])

    return (
        <div className="gentext-container">
            <div className="gentext-header">
                <button
                    type="button"
                    className="generated-text-title"
                    aria-expanded={isExpanded}
                    aria-controls={outputId}
                    onClick={() => setExpanded((expanded) => !expanded)}
                >
                    Generated Text
                    {isExpanded ? (
                        <ChevronUp size={16} aria-hidden="true" />
                    ) : (
                        <ChevronDown size={16} aria-hidden="true" />
                    )}
                </button>

                {!isEditAllowed && (
                    <button
                        type="button"
                        className="generated-text-edit-button edit-disabled"
                        onClick={() => {
                            setExpanded(true)
                            setEditAllowed(true)
                        }}
                    >
                        <Pencil className="lucide-button-icon edit-text-icon" />
                        <span>Edit With JSON</span>
                    </button>
                )}
            </div>

            <div
                id={outputId}
                className="gentext-output-card"
                hidden={!isExpanded}
            >
                {isEditAllowed && (
                    <div className="json-editor-header">
                        <span>JSON Editor</span>

                        <button
                            className="json-save-button"
                            disabled={isSaving}
                            onClick={async () => {
                                setSaving(true)
                                setSaveError('')
                                try {
                                    await updateGeneratedText(genTextVal)
                                    setEditAllowed(false)
                                } catch {
                                    setSaveError(
                                        'Could not save JSON. Check the JSON and try again.'
                                    )
                                } finally {
                                    setSaving(false)
                                }
                            }}
                        >
                            {isSaving ? 'Saving...' : 'Save'}
                        </button>
                    </div>
                )}

                {saveError && <p role="alert">{saveError}</p>}
                <textarea
                    ref={textareaRef}
                    className="generated-textarea"
                    value={genTextVal}
                    placeholder="Generated text will appear here..."
                    onChange={(event) => {
                        setGenTextVal(event.target.value)
                    }}
                    readOnly={!isEditAllowed || isSaving}
                />
            </div>
        </div>
    )
}
export default GeneratedTextArea
