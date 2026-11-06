import { useState } from 'react'
import { getExamples, type ExampleSnippet } from '../../lib/api'

interface Props {
    resumeId: string
    sectionId: string
    entryId: string
    rawInput: string
}

/** Anonymised lines from seniors' resumes. Learn the shape, then write your own. */
export default function ExamplesPanel({
    resumeId,
    sectionId,
    entryId,
    rawInput,
}: Props) {
    const [items, setItems] = useState<ExampleSnippet[] | null>(null)
    const [loading, setLoading] = useState(false)
    const [failed, setFailed] = useState(false)

    const load = async () => {
        setLoading(true)
        setFailed(false)
        try {
            setItems(await getExamples(resumeId, sectionId, entryId, rawInput))
        } catch {
            setFailed(true)
        } finally {
            setLoading(false)
        }
    }

    if (items === null) {
        return (
            <div className="examples-closed">
                <button
                    type="button"
                    className="guided-open"
                    onClick={() => void load()}
                    disabled={loading}
                >
                    {loading
                        ? 'Finding examples…'
                        : 'See how seniors wrote something similar'}
                </button>
                {failed && (
                    <span className="examples-note">
                        {' '}
                        Could not load examples right now.
                    </span>
                )}
            </div>
        )
    }

    return (
        <div className="examples-open">
            <div className="examples-head">
                <strong>How others wrote it</strong>
                <button
                    type="button"
                    className="guided-open"
                    onClick={() => setItems(null)}
                >
                    Hide
                </button>
            </div>
            <p className="examples-note">
                Names and contacts are removed. Use these for the shape, then
                write your own facts.
            </p>
            {items.length === 0 && (
                <p className="examples-note">
                    No close examples yet for this section.
                </p>
            )}
            {items.map((e) => (
                <div className="example-card" key={e.id}>
                    <div className="example-meta">
                        {e.title && <strong>{e.title}</strong>}
                        <span>
                            {[e.department, e.domain]
                                .filter(Boolean)
                                .join(' · ')}
                            {e.isSample ? ' · sample' : ''}
                        </span>
                    </div>
                    <p>{e.text}</p>
                    {e.sourceUrl && (
                        <a href={e.sourceUrl} target="_blank" rel="noreferrer">
                            Open this resume ↗
                        </a>
                    )}
                </div>
            ))}
        </div>
    )
}
