import { useCallback, useEffect, useState } from 'react'
import { getAiUsage, type AiUsage } from '../../lib/api'

const mins = (s: number) =>
    s >= 90 ? `${Math.ceil(s / 60)} min` : `${Math.max(1, s)} s`

/** "AI left: 17 of 20". Counts down to the reset when the allowance runs out. */
export function AiQuotaPill() {
    const [usage, setUsage] = useState<AiUsage | null>(null)
    const [tick, setTick] = useState(0)

    const load = useCallback(() => {
        getAiUsage()
            .then(setUsage)
            .catch(() => setUsage(null))
    }, [])

    useEffect(() => {
        load()
        window.addEventListener('orbit:ai-used', load)
        return () => window.removeEventListener('orbit:ai-used', load)
    }, [load])

    // Once per second only while out of AI, to show the countdown.
    const out = usage && (usage.short.left === 0 || usage.daily.left === 0)
    useEffect(() => {
        if (!out) return
        const id = window.setInterval(() => setTick((n) => n + 1), 1000)
        return () => window.clearInterval(id)
    }, [out])

    if (!usage) return null
    const w = usage.daily.left === 0 ? usage.daily : usage.short
    const remaining = Math.max(0, w.resetsIn - tick)
    if (out && remaining === 0 && tick > 0) {
        setTimeout(() => {
            setTick(0)
            load()
        }, 0)
    }
    return (
        <span
            className={`status-pill${out ? ' status-pill--out' : ''}`}
            title="AI calls you can make right now. Writing by hand never uses any."
        >
            {out
                ? `AI is resting. Back in ${mins(remaining)}`
                : `AI left: ${usage.short.left} of ${usage.short.limit}`}
        </span>
    )
}

/** "Saved" / "Saving…" fed by the api layer's events. */
export function SavedIndicator() {
    const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved')
    useEffect(() => {
        const a = () => setState('saving')
        const b = () => setState('saved')
        const c = () => setState('failed')
        window.addEventListener('orbit:saving', a)
        window.addEventListener('orbit:saved', b)
        window.addEventListener('orbit:save-failed', c)
        return () => {
            window.removeEventListener('orbit:saving', a)
            window.removeEventListener('orbit:saved', b)
            window.removeEventListener('orbit:save-failed', c)
        }
    }, [])
    return (
        <span className={`status-saved status-saved--${state}`} role="status">
            {state === 'saving'
                ? 'Saving…'
                : state === 'failed'
                  ? 'Could not save. Check your connection.'
                  : 'All changes saved'}
        </span>
    )
}
