import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
    createCheckpoint,
    listVersions,
    restoreVersion,
    type VersionSummary,
} from '../../lib/api'
import type { Resume } from '../../types/resume'

interface Props {
    resumeId: string
    onClose: () => void
    onRestored: (resume: Resume) => void
}

export default function HistoryPanel({ resumeId, onClose, onRestored }: Props) {
    const [items, setItems] = useState<VersionSummary[] | null>(null)
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const load = () =>
        listVersions(resumeId)
            .then(setItems)
            .catch(() => setError('Could not load history.'))
    useEffect(() => {
        void load()
    }, [resumeId]) // eslint-disable-line react-hooks/exhaustive-deps

    return createPortal(
        <div
            className="pop-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hist-title"
            onClick={onClose}
        >
            <div className="pop-card" onClick={(e) => e.stopPropagation()}>
                <div className="pop-head">
                    <h2 id="hist-title">Version history</h2>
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
                    We save a version as you edit and keep the last 24 hours.
                    Restoring keeps your current version too, so you can always
                    go back.
                </p>
                <button
                    type="button"
                    className="pop-btn"
                    disabled={busy !== null}
                    onClick={async () => {
                        setBusy('new')
                        try {
                            await createCheckpoint(resumeId)
                            await load()
                        } finally {
                            setBusy(null)
                        }
                    }}
                >
                    Save a checkpoint now
                </button>
                {error && <p className="pop-error">{error}</p>}
                <ul className="pop-list">
                    {items?.map((v, i) => (
                        <li key={v.id}>
                            <div>
                                <strong>
                                    {new Date(v.createdAt).toLocaleString()}
                                </strong>
                                <span>
                                    {v.sections} sections · {v.entries} entries
                                    {i === 0 ? ' · latest' : ''}
                                </span>
                            </div>
                            <button
                                type="button"
                                className="pop-btn"
                                disabled={busy !== null}
                                onClick={async () => {
                                    setBusy(v.id)
                                    setError(null)
                                    try {
                                        onRestored(
                                            await restoreVersion(resumeId, v.id)
                                        )
                                        onClose()
                                    } catch {
                                        setError(
                                            'Could not restore that version.'
                                        )
                                    } finally {
                                        setBusy(null)
                                    }
                                }}
                            >
                                {busy === v.id ? 'Restoring…' : 'Restore'}
                            </button>
                        </li>
                    ))}
                    {items?.length === 0 && (
                        <li>No versions yet. They appear as you edit.</li>
                    )}
                    {items === null && !error && <li>Loading…</li>}
                </ul>
            </div>
        </div>,
        document.body
    )
}
