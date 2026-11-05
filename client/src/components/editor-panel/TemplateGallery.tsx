import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { listTemplates, switchTemplate } from '../../lib/api'
import type { ResumeTemplate } from '../../types/resume'

const BLURB: Record<string, string> = {
    'iitb-general': 'The IIT Bombay campus format. Logo header, grades table.',
    'external-standard': 'The same layout for applications outside campus.',
    'jake-general': 'Clean and compact. The most popular tech resume layout.',
    'awesome-cv-general': 'Colourful headings with a modern feel.',
    'ats-plain-general':
        'No tables or fancy fonts. Safest for online application systems.',
    'research-cv-general': 'Serif and roomy. For research and higher studies.',
    'modern-two-column-general':
        'Skills and coursework in a side column. One page only.',
}

interface Props {
    resumeId: string
    currentKey: string
    onClose: () => void
    /** Called after a successful switch so the editor can reload. */
    onSwitched: () => void
}

export default function TemplateGallery({
    resumeId,
    currentKey,
    onClose,
    onSwitched,
}: Props) {
    const [templates, setTemplates] = useState<ResumeTemplate[] | null>(null)
    const [confirm, setConfirm] = useState<{
        key: string
        notes: string[]
    } | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        listTemplates()
            .then(setTemplates)
            .catch(() => setError('Could not load templates.'))
    }, [])

    const choose = async (key: string) => {
        setError(null)
        setBusy(true)
        try {
            const plan = await switchTemplate(resumeId, {
                templateKey: key,
                dryRun: true,
            })
            const notes: string[] = []
            if ('plan' in plan) {
                if (plan.plan.willHide.length)
                    notes.push(
                        `Hidden in this template (your text is kept): ${plan.plan.willHide.join(', ')}.`
                    )
                if (plan.plan.willAddEmpty.length)
                    notes.push(
                        `New empty sections: ${plan.plan.willAddEmpty.join(', ')}.`
                    )
            }
            setConfirm({ key, notes })
        } catch {
            setError('Could not check that template. Try again.')
        } finally {
            setBusy(false)
        }
    }

    const apply = async () => {
        if (!confirm) return
        setBusy(true)
        try {
            await switchTemplate(resumeId, { templateKey: confirm.key })
            onSwitched()
            onClose()
        } catch {
            setError('Could not switch templates.')
        } finally {
            setBusy(false)
        }
    }

    return createPortal(
        <div
            className="pop-overlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tpl-title"
            onClick={onClose}
        >
            <div
                className="pop-card gallery-card"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="pop-head">
                    <h2 id="tpl-title">Choose a look</h2>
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
                    Your content stays the same. Only the design changes.
                    Previews use sample text.
                </p>
                {error && <p className="pop-error">{error}</p>}
                {confirm && (
                    <div className="gallery-confirm">
                        <strong>
                            Switch to{' '}
                            {
                                templates?.find((t) => t.key === confirm.key)
                                    ?.displayName
                            }
                            ?
                        </strong>
                        {confirm.notes.map((n) => (
                            <p key={n}>{n}</p>
                        ))}
                        <div className="pop-row">
                            <button
                                type="button"
                                className="pop-btn pop-btn--primary"
                                disabled={busy}
                                onClick={() => void apply()}
                            >
                                {busy ? 'Switching…' : 'Switch'}
                            </button>
                            <button
                                type="button"
                                className="pop-btn"
                                onClick={() => setConfirm(null)}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}
                <div className="gallery-grid">
                    {templates?.map((t) => (
                        <button
                            key={t.key}
                            type="button"
                            className={`gallery-item${t.key === currentKey ? ' is-current' : ''}`}
                            disabled={busy || t.key === currentKey}
                            onClick={() => void choose(t.key)}
                        >
                            <img
                                src={`/templates/${t.key}.png`}
                                alt={`${t.displayName} preview`}
                                loading="lazy"
                            />
                            <strong>
                                {t.displayName}
                                {t.key === currentKey ? ' (current)' : ''}
                            </strong>
                            <span>{BLURB[t.key] ?? ''}</span>
                            {t.maxPages === 1 && <em>One page only</em>}
                        </button>
                    ))}
                    {templates === null && !error && <p>Loading…</p>}
                </div>
            </div>
        </div>,
        document.body
    )
}
