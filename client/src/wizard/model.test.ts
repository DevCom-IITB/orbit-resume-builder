import { describe, expect, it } from 'vitest'
import {
    bulletFeedback,
    completeness,
    emptyData,
    headerContent,
    isIitb,
    mainEducationRow,
    nextBestStep,
    projectContent,
    toBullets,
} from './model'

describe('wizard model', () => {
    it('splits bullets by line and strips markers', () => {
        expect(
            toBullets('- built a thing\n\n• tested it\n  * shipped')
        ).toEqual(['built a thing', 'tested it', 'shipped'])
    })

    it('builds header and education from the basics', () => {
        const d = emptyData()
        d.basics = {
            ...d.basics,
            name: ' Jane ',
            college: 'IIT Bombay',
            degree: 'B.Tech.',
            gradYear: '2028',
            cpi: '9.1/10',
        }
        expect(headerContent(d.basics).name).toBe('Jane')
        expect(headerContent(d.basics).institution).toBe('IIT Bombay')
        expect(mainEducationRow(d.basics).year).toBe('2028')
        expect(isIitb(d.basics.college)).toBe(true)
        expect(isIitb('NIT Trichy')).toBe(false)
    })

    it('puts the tech stack in the project summary', () => {
        const c = projectContent({
            id: 'x',
            title: 'Orbit',
            org: 'DevCom',
            timeline: '2026',
            tech: 'React, Django',
            details: '- a\n- b',
        })
        expect(c.summary).toBe('Tech: React, Django')
        expect(c.bullets).toEqual(['a', 'b'])
    })

    it('scores completeness and suggests the next step', () => {
        const d = emptyData()
        expect(completeness(d)).toBe(0)
        expect(nextBestStep(d)).toMatch(/name and email/)
        d.basics = {
            ...d.basics,
            name: 'J',
            email: 'j@x.in',
            cpi: '9',
            college: 'X',
            degree: 'B.Tech.',
        }
        expect(completeness(d)).toBeGreaterThan(0)
        expect(nextBestStep(d)).toMatch(/project/)
    })
})

describe('bulletFeedback', () => {
    it('flags short points and missing numbers', () => {
        const tips = bulletFeedback(['Made a website'])
        expect(tips.join(' ')).toMatch(/second point/)
        expect(tips.join(' ')).toMatch(/very short/)
        expect(tips.join(' ')).toMatch(/number/)
    })
    it('is quiet for full points with a number', () => {
        const l =
            'Built a React dashboard that cut report time for 120 students by half using cached queries'
        expect(bulletFeedback([l, l])).toEqual([])
    })
})
