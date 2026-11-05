import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
    getShare,
    resolveComment,
    revokeShare,
    saveShare,
    type ReviewComment,
    type ShareLinkInfo,
} from '../../lib/api'

interface Props {
    resumeId: string
    onClose: () => void
}

const EXPIRY = [
    { label: 'Never', value: null },
    { label: '7 days', value: 7 },
    { label: '30 days', value: 30 },
]

export default function SharePanel({ resumeId, onClose }: Props) {
    const [link, setLink] = useState<ShareLinkInfo | null>(null)
    const [comments, setComments] = useState<ReviewComment[]>([])
    const [loaded, setLoaded] = useState(false)
    const [days, setDays] = useState<number | null>(7)
    const [allow, setAllow] = useState(true)
    const [copied, setCopied] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        getShare(resumeId)
            .then((s) => {
                setLink(s.link)
                setComments(s.comments)
                if (s.link) setAllow(s.link.allowComments)
            })
            .catch(() => setError('Could not load sharing settings.'))
            .finally(() => setLoaded(true))
    }, [resumeId])

    const url = link ? `${window.location.origin}/shared/${link.token}` : ''

    const save = async () => {
        setError(null)
        try {
            setLink(
                await saveShare(resumeId, {
                    expiresInDays: days,
                    allowComments: allow,
                })
            )
        } catch {
            setError('Could not save the link.')
        }
    }

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        } catch {
            setError('Could not copy. Select the link and copy it yourself.')
        }
    }

    return createPortal(
        <div
            className="pop-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-title"
            onClick={onClose}
        >
            <div className="pop-card" onClick={(e) => e.stopPropagation()}>
                <div className="pop-head">
                    <h2 id="share-title">Share for review</h2>
                    <button
                        type="button"
                        className="pop-x"
                        onClick={onClose}
                        aria-label="Close"
                    >
                        ×
                    </button>
                </div>
                <p className="pop-note">
                    Anyone with the link can read this resume, including your
                    email and phone. Share it only with people you trust, and
                    turn it off when you are done.
                </p>
                {!loaded ? (
                    <p>Loading…</p>
                ) : (
                    <>
                        <div className="pop-row">
                            <label>
                                Link expires
                                <select
                                    value={days ?? ''}
                                    onChange={(e) =>
                                        setDays(
                                            e.target.value === ''
                                                ? null
                                                : Number(e.target.value)
                                        )
                                    }
                                >
                                    {EXPIRY.map((o) => (
                                        <option
                                            key={o.label}
                                            value={o.value ?? ''}
                                        >
                                            {o.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="pop-check">
                                <input
                                    type="checkbox"
                                    checked={allow}
                                    onChange={(e) => setAllow(e.target.checked)}
                                />{' '}
                                Reviewers can comment
                            </label>
                        </div>
                        <div className="pop-row">
                            <button
                                type="button"
                                className="pop-btn pop-btn--primary"
                                onClick={() => void save()}
                            >
                                {link ? 'Update link' : 'Create link'}
                            </button>
                            {link && (
                                <button
                                    type="button"
                                    className="pop-btn"
                                    onClick={async () => {
                                        await revokeShare(resumeId)
                                        setLink(null)
                                    }}
                                >
                                    Turn off link
                                </button>
                            )}
                        </div>
                        {link && (
                            <div className="pop-linkbox">
                                <input
                                    readOnly
                                    value={url}
                                    aria-label="Share link"
                                    onFocus={(e) => e.currentTarget.select()}
                                />
                                <button
                                    type="button"
                                    className="pop-btn"
                                    onClick={() => void copy()}
                                >
                                    {copied ? 'Copied' : 'Copy'}
                                </button>
                            </div>
                        )}
                        {error && <p className="pop-error">{error}</p>}
                        <h3 className="pop-sub">
                            Comments ({comments.length})
                        </h3>
                        <ul className="pop-list">
                            {comments.length === 0 && <li>No comments yet.</li>}
                            {comments.map((c) => (
                                <li
                                    key={c.id}
                                    className={
                                        c.resolved ? 'is-resolved' : undefined
                                    }
                                >
                                    <div>
                                        <strong>{c.authorName}</strong>
                                        <span>{c.text}</span>
                                    </div>
                                    <button
                                        type="button"
                                        className="pop-btn"
                                        onClick={async () => {
                                            const next = await resolveComment(
                                                resumeId,
                                                c.id,
                                                !c.resolved
                                            )
                                            setComments((cur) =>
                                                cur.map((x) =>
                                                    x.id === c.id ? next : x
                                                )
                                            )
                                        }}
                                    >
                                        {c.resolved ? 'Reopen' : 'Done'}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </div>
        </div>,
        document.body
    )
}
