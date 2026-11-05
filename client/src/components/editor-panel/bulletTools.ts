// Local, instant checks on resume bullets. No AI involved.

export interface Flag {
    code: 'weak' | 'nonumber' | 'long' | 'short' | 'repeat' | 'typo'
    text: string
}

const WEAK = [
    'worked on',
    'helped with',
    'helped in',
    'was responsible for',
    'responsible for',
    'involved in',
    'participated in',
    'assisted in',
    'tried to',
    'various',
    'etc',
    'a lot of',
]

// Common slips in student writing. Small on purpose; a spell checker it is not.
const TYPOS: Record<string, string> = {
    recieved: 'received',
    seperate: 'separate',
    definately: 'definitely',
    occured: 'occurred',
    sucessfully: 'successfully',
    successfuly: 'successfully',
    developped: 'developed',
    implmented: 'implemented',
    algorithim: 'algorithm',
    databse: 'database',
    managment: 'management',
    enviroment: 'environment',
    acheived: 'achieved',
    teh: 'the',
    wich: 'which',
    adress: 'address',
    analyse: 'analyze',
}

export const firstWord = (b: string) =>
    (b.trim().split(/\s+/)[0] ?? '').toLowerCase().replace(/[^a-z]/g, '')

export function lintBullet(bullet: string, siblings: string[] = []): Flag[] {
    const flags: Flag[] = []
    const lower = bullet.toLowerCase()
    const weak = WEAK.find((w) => lower.includes(w))
    if (weak)
        flags.push({
            code: 'weak',
            text: `"${weak}" is vague. Say what you actually did.`,
        })
    for (const word of lower.match(/[a-z]+/g) ?? []) {
        if (TYPOS[word]) {
            flags.push({
                code: 'typo',
                text: `"${word}" should be "${TYPOS[word]}".`,
            })
            break
        }
    }
    if (!/\d/.test(bullet))
        flags.push({
            code: 'nonumber',
            text: 'No number here. Add one only if you know it: users, size, speed, rank.',
        })
    if (bullet.length > 190)
        flags.push({
            code: 'long',
            text: 'Long. Two full lines is the most that reads well.',
        })
    if (bullet.trim().length < 40)
        flags.push({
            code: 'short',
            text: 'Very short. Add the tool or the outcome.',
        })
    const fw = firstWord(bullet)
    if (fw && siblings.filter((s) => firstWord(s) === fw).length >= 2) {
        flags.push({
            code: 'repeat',
            text: `Several bullets start with "${fw}". Vary the opening verb.`,
        })
    }
    return flags
}

export interface Part {
    text: string
    kind: 'same' | 'added'
}

/** Word-level diff of `after` against `before`: marks words that were not in the original. */
export function wordDiff(before: string, after: string): Part[] {
    const a = before.split(/\s+/).filter(Boolean)
    const b = after.split(/\s+/).filter(Boolean)
    const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, '')
    // longest common subsequence
    const dp = Array.from({ length: a.length + 1 }, () =>
        new Array<number>(b.length + 1).fill(0)
    )
    for (let i = a.length - 1; i >= 0; i--)
        for (let j = b.length - 1; j >= 0; j--)
            dp[i][j] =
                norm(a[i]) === norm(b[j])
                    ? dp[i + 1][j + 1] + 1
                    : Math.max(dp[i + 1][j], dp[i][j + 1])
    const parts: Part[] = []
    let i = 0
    let j = 0
    while (j < b.length) {
        if (i < a.length && norm(a[i]) === norm(b[j])) {
            parts.push({ text: b[j], kind: 'same' })
            i++
            j++
        } else if (i < a.length && dp[i + 1][j] >= dp[i][j + 1]) {
            i++
        } else {
            parts.push({ text: b[j], kind: 'added' })
            j++
        }
    }
    return parts
}

/** Every bullet in a section entry's content, with a path to write changes back. */
export function collectBullets(
    content: unknown
): { item: number; index: number; text: string }[] {
    const items = Array.isArray(content) ? content : content ? [content] : []
    const out: { item: number; index: number; text: string }[] = []
    items.forEach((it, item) => {
        const bullets = (it as { bullets?: unknown })?.bullets
        if (Array.isArray(bullets))
            bullets.forEach(
                (text, index) =>
                    typeof text === 'string' && out.push({ item, index, text })
            )
    })
    return out
}

export function replaceBullet(
    content: unknown,
    item: number,
    index: number,
    text: string
): unknown {
    if (!Array.isArray(content)) {
        const c = content as { bullets?: string[] }
        return {
            ...c,
            bullets: (c.bullets ?? []).map((b, i) => (i === index ? text : b)),
        }
    }
    return content.map((it, i) =>
        i === item
            ? {
                  ...it,
                  bullets: (it.bullets as string[]).map((b, k) =>
                      k === index ? text : b
                  ),
              }
            : it
    )
}
