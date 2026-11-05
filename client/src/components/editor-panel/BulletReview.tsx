import { useMemo, useState } from 'react'
import { LLMGenerationError, rewriteBullet } from '../../lib/api'
import {
    collectBullets,
    lintBullet,
    replaceBullet,
    wordDiff,
} from './bulletTools'

interface Props {
    resumeId: string
    sectionId: string
    entryId: string
    rawInput: string
    content: unknown
    onChange: (content: unknown) => void
}

/** Plain-language review of each bullet: tips, a diff against what you wrote, and rewrites. */
export default function BulletReview({
    resumeId,
    sectionId,
    entryId,
    rawInput,
    content,
    onChange,
}: Props) {
    const bullets = useMemo(() => collectBullets(content), [content])
    const [showDiff, setShowDiff] = useState(false)
    const [open, setOpen] = useState<string | null>(null)
    const [variants, setVariants] = useState<string[]>([])
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    if (bullets.length === 0) return null

    const all = bullets.map((b) => b.text)
    const keyOf = (b: { item: number; index: number }) => `${b.item}:${b.index}`

    const loadVariants = async (b: (typeof bullets)[number]) => {
        setOpen(keyOf(b))
        setVariants([])
        setMessage(null)
        setBusy(true)
        try {
            const v = await rewriteBullet(resumeId, sectionId, entryId, b.text)
            setVariants(v)
            if (v.length === 0)
                setMessage(
                    'No safe rewrite found. This bullet is probably fine as it is.'
                )
        } catch (err) {
            setMessage(
                err instanceof LLMGenerationError && err.payload.retryAfter
                    ? `${err.payload.message} Try again in ${Math.ceil(err.payload.retryAfter / 60)} min.`
                    : 'Could not get rewrites right now.'
            )
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="bullet-review">
            <div className="bullet-review__head">
                <strong>Review your bullets</strong>
                <label>
                    <input
                        type="checkbox"
                        checked={showDiff}
                        onChange={(e) => setShowDiff(e.target.checked)}
                    />{' '}
                    Show what AI changed
                </label>
            </div>
            {bullets.map((b) => {
                const flags = lintBullet(b.text, all)
                return (
                    <div className="bullet-review__row" key={keyOf(b)}>
                        <p>
                            {showDiff
                                ? wordDiff(rawInput, b.text).map((p, i) => (
                                      <span
                                          key={i}
                                          className={
                                              p.kind === 'added'
                                                  ? 'diff-added'
                                                  : undefined
                                          }
                                      >
                                          {p.text}{' '}
                                      </span>
                                  ))
                                : b.text}
                        </p>
                        {flags.length > 0 && (
                            <ul className="bullet-review__flags">
                                {flags.map((f) => (
                                    <li key={f.code}>{f.text}</li>
                                ))}
                            </ul>
                        )}
                        <button
                            type="button"
                            className="bullet-review__btn"
                            disabled={busy}
                            onClick={() => void loadVariants(b)}
                        >
                            Suggest rewrites
                        </button>
                        {open === keyOf(b) && (
                            <div
                                className="bullet-review__variants"
                                aria-live="polite"
                            >
                                {busy && <span>Thinking…</span>}
                                {message && <span>{message}</span>}
                                {variants.map((v) => (
                                    <button
                                        key={v}
                                        type="button"
                                        onClick={() => {
                                            onChange(
                                                replaceBullet(
                                                    content,
                                                    b.item,
                                                    b.index,
                                                    v
                                                )
                                            )
                                            setOpen(null)
                                        }}
                                    >
                                        {v}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )
            })}
        </div>
    )
}
