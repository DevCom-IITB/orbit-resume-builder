import { describe, expect, it } from 'vitest'
import {
    collectBullets,
    lintBullet,
    replaceBullet,
    wordDiff,
} from './bulletTools'

describe('bullet tools', () => {
    it('flags vague, number-less and repeated bullets', () => {
        const flags = lintBullet('Worked on a website for the club', [])
        expect(flags.map((f) => f.code)).toEqual(
            expect.arrayContaining(['weak', 'nonumber'])
        )
        const sibs = ['Built a', 'Built b', 'Built c']
        expect(
            lintBullet(
                'Built d with 3 tools and enough words to read like a real bullet',
                sibs
            ).some((f) => f.code === 'repeat')
        ).toBe(true)
        expect(
            lintBullet(
                'Cut report time from 2 hours to 10 minutes using a React dashboard',
                []
            )
        ).toEqual([])
    })

    it('catches common typos', () => {
        expect(
            lintBullet(
                'Sucessfully shipped a 3 page web app for the whole club this year',
                []
            ).some((f) => f.code === 'typo')
        ).toBe(true)
    })

    it('marks only new words as added', () => {
        const parts = wordDiff('made a chat app', 'Built a real-time chat app')
        expect(
            parts.filter((p) => p.kind === 'added').map((p) => p.text)
        ).toEqual(['Built', 'real-time'])
    })

    it('reads and writes bullets in list and object content', () => {
        const content = [
            { title: 'A', bullets: ['x', 'y'] },
            { title: 'B', bullets: ['z'] },
        ]
        expect(collectBullets(content)).toHaveLength(3)
        expect(replaceBullet(content, 1, 0, 'new')).toEqual([
            { title: 'A', bullets: ['x', 'y'] },
            { title: 'B', bullets: ['new'] },
        ])
        expect(replaceBullet({ bullets: ['a', 'b'] }, 0, 1, 'c')).toEqual({
            bullets: ['a', 'c'],
        })
    })
})
