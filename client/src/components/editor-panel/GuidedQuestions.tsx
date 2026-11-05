import { useState } from 'react'
import { composeAnswers, type Guide } from './guided'

interface Props {
    guide: Guide
    onApply: (text: string) => void
}

/** One question at a time. Fills the description box; nothing is sent to AI here. */
export default function GuidedQuestions({ guide, onApply }: Props) {
    const [open, setOpen] = useState(false)
    const [i, setI] = useState(0)
    const [answers, setAnswers] = useState<string[]>([])
    const q = guide.questions[i]
    const last = i === guide.questions.length - 1

    if (!open) {
        return (
            <div className="guided-closed">
                <span className="guided-example">
                    <strong>Example:</strong> {guide.example}
                </span>
                <button
                    type="button"
                    className="guided-open"
                    onClick={() => setOpen(true)}
                >
                    Not sure what to write? Answer {guide.questions.length}{' '}
                    quick questions
                </button>
            </div>
        )
    }

    const finish = (all: string[]) => {
        const text = composeAnswers(guide, all)
        if (text) onApply(text)
        setOpen(false)
        setI(0)
        setAnswers([])
    }

    const next = () => (last ? finish(answers) : setI(i + 1))

    return (
        <div
            className="guided-open-card"
            role="group"
            aria-label="Guided questions"
        >
            <div className="guided-step">
                Question {i + 1} of {guide.questions.length}
            </div>
            <label className="guided-q" htmlFor="guided-answer">
                {q.label}
            </label>
            <input
                id="guided-answer"
                autoFocus
                value={answers[i] ?? ''}
                placeholder={q.hint}
                onChange={(e) => {
                    const copy = [...answers]
                    copy[i] = e.target.value
                    setAnswers(copy)
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault()
                        next()
                    }
                }}
            />
            <div className="guided-actions">
                <button
                    type="button"
                    onClick={() => (i === 0 ? setOpen(false) : setI(i - 1))}
                >
                    {i === 0 ? 'Close' : 'Back'}
                </button>
                <button type="button" onClick={next}>
                    Skip
                </button>
                <button type="button" className="primary" onClick={next}>
                    {last ? 'Use my answers' : 'Next'}
                </button>
            </div>
        </div>
    )
}
