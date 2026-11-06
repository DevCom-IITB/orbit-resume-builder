// Under each wizard card: an "Improve with AI" button, instant feedback on length,
// and seniors' examples that open the original resume in a new tab.
import { useState } from 'react'
import { getSectionExamples, type ExampleSnippet } from '../lib/api'
import { bulletFeedback } from './model'

interface Props {
    sectionKey: string
    /** What the student wrote, one point per line. */
    text: string
    /** Words to find similar senior entries with. */
    query: string
    kind?: 'bullets' | 'achievement'
    /** Saves the card, asks the AI to polish it, returns the new text. Throws a readable Error on failure. */
    onImprove: () => Promise<string>
    onApply: (text: string) => void
}

export default function EntryAssist({
    sectionKey,
    text,
    query,
    kind = 'bullets',
    onImprove,
    onApply,
}: Props) {
    const [busy, setBusy] = useState(false)
    const [err, setErr] = useState<string | null>(null)
    const [shown, setShown] = useState<string | null>(null) // feedback source after AI ran
    const [examples, setExamples] = useState<ExampleSnippet[] | null>(null)
    const [loadingEx, setLoadingEx] = useState(false)

    const current = shown ?? text
    const tips = bulletFeedback(current.split('\n'), kind)

    const improve = async () => {
        setBusy(true)
        setErr(null)
        try {
            const out = await onImprove()
            if (out) {
                onApply(out)
                setShown(out)
            }
        } catch (e) {
            setErr(
                e instanceof Error
                    ? e.message
                    : 'Could not improve this right now.'
            )
        } finally {
            setBusy(false)
        }
    }

    const loadExamples = async () => {
        setLoadingEx(true)
        try {
            setExamples(await getSectionExamples(sectionKey, query || text))
        } catch {
            setExamples([])
        } finally {
            setLoadingEx(false)
        }
    }

    return (
        <div className="wz-assist">
            <div className="wz-row">
                <button
                    type="button"
                    className="wz-btn wz-btn--primary"
                    disabled={busy || !text.trim()}
                    onClick={() => void improve()}
                >
                    {busy ? 'Improving…' : '✨ Improve with AI'}
                </button>
                <button
                    type="button"
                    className="wz-btn"
                    disabled={loadingEx}
                    onClick={() =>
                        examples ? setExamples(null) : void loadExamples()
                    }
                >
                    {loadingEx
                        ? 'Finding…'
                        : examples
                          ? 'Hide seniors’ examples'
                          : 'See how seniors wrote this'}
                </button>
            </div>
            {err && <p className="wz-assist__err">{err}</p>}
            {text.trim() && (
                <ul className="wz-assist__tips">
                    {tips.length === 0 ? (
                        <li className="wz-assist__ok">
                            Looks good. This should fill its space well.
                        </li>
                    ) : (
                        tips.map((t) => <li key={t}>{t}</li>)
                    )}
                </ul>
            )}
            {examples && (
                <div className="wz-assist__examples">
                    {examples.length === 0 && (
                        <p>No close examples yet for this section.</p>
                    )}
                    {examples.map((e) => (
                        <div className="wz-assist__ex" key={e.id}>
                            <strong>{e.title || 'Example'}</strong>
                            <span>
                                {[e.department, e.domain, e.seasonYear]
                                    .filter(Boolean)
                                    .join(' · ')}
                                {e.isSample ? ' · sample' : ''}
                            </span>
                            <p>{e.text}</p>
                            {e.sourceUrl && (
                                <a
                                    href={e.sourceUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    Open this resume ↗
                                </a>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
