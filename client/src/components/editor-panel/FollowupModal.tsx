import { useState } from 'react'
import { createPortal } from 'react-dom'

interface Props {
    questions: string[]
    onSubmit: (answers: string[]) => void
    onSkip: () => void
}

/** A few quick questions before generating. Skipping writes the entry in general terms. */
export default function FollowupModal({ questions, onSubmit, onSkip }: Props) {
    const [answers, setAnswers] = useState<string[]>(questions.map(() => ''))
    return createPortal(
        <div
            className="followup-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="followup-title"
        >
            <div className="followup-card">
                <h2 id="followup-title">A few quick details</h2>
                <p>
                    These make your bullets stronger. Answer what you can, or
                    skip and we will keep it general. We never add facts you did
                    not give us.
                </p>
                {questions.map((q, i) => (
                    <label key={q} className="followup-q">
                        <span>{q}</span>
                        <input
                            autoFocus={i === 0}
                            value={answers[i]}
                            onChange={(e) =>
                                setAnswers(
                                    answers.map((a, j) =>
                                        j === i ? e.target.value : a
                                    )
                                )
                            }
                        />
                    </label>
                ))}
                <div className="followup-actions">
                    <button type="button" onClick={onSkip}>
                        Skip, keep it general
                    </button>
                    <button
                        type="button"
                        className="primary"
                        onClick={() => onSubmit(answers)}
                    >
                        Continue
                    </button>
                </div>
            </div>
        </div>,
        document.body
    )
}
