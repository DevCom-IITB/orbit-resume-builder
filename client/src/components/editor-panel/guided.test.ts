import { describe, expect, it } from 'vitest'
import { GUIDES, composeAnswers, guideFor } from './guided'

describe('guided questions', () => {
    it('has a guide for every section a student writes in', () => {
        for (const k of [
            'key_projects',
            'other_projects',
            'professional_experience',
            'positions_of_responsibility',
            'technical_skills',
        ]) {
            expect(guideFor(k)?.questions.length).toBeGreaterThan(1)
        }
        expect(guideFor('nope')).toBeUndefined()
    })

    it('joins only answered questions and tidies the labels', () => {
        const g = GUIDES.key_projects
        const text = composeAnswers(g, [
            'Orbit, a resume builder',
            '',
            'Wrote the API',
        ])
        expect(text).toBe(
            'What is it called and what does it do: Orbit, a resume builder\nWhat exactly did you do yourself: Wrote the API'
        )
    })
})
