import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { getPromptForSection } from '../../lib/aiPromptTemplates'


interface CopyPromptButtonProps {
    sectionKey: string
    variant: 'editor' | 'wizard'
}

export default function CopyPromptButton({
    sectionKey,
    variant,
}: CopyPromptButtonProps) {
    const prompt = getPromptForSection(sectionKey)
    const [copied, setCopied] = useState(false)
    const timerRef = useRef<number | null>(null)

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        }
    }, [])

    if (!prompt) return null

    const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation()

        try {
            await navigator.clipboard.writeText(prompt)
        } catch {
            const ta = document.createElement('textarea')
            ta.value = prompt
            ta.style.position = 'fixed'
            ta.style.opacity = '0'
            document.body.appendChild(ta)
            ta.select()
            document.execCommand('copy')
            document.body.removeChild(ta)
        }

        setCopied(true)
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(false), 2000)
    }

    const baseClass =
        variant === 'wizard' ? 'wz-copy-prompt-btn' : 'editor-copy-prompt-btn'

    return (
        <button
            type="button"
            className={`${baseClass}${copied ? ' is-copied' : ''}`}
            onClick={handleCopy}
            title="Copy AI prompt to gather metrics & details for this section"
        >
            {copied ? (
                <>
                    <Check size={14} aria-hidden="true" />
                    <span>Copied to clipboard</span>
                </>
            ) : (
                <>
                    <Copy size={14} aria-hidden="true" />
                    <span>Copy prompt</span>
                </>
            )}
        </button>
    )
}
