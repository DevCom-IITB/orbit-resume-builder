// Runs the wizard's sync code against a real dev server:
//   ORBIT_LIVE=1 VITE_API_HOST=http://localhost:8001 npx vitest run sync.live
import { describe, expect, it } from 'vitest'
import { APIInstance, getResume, renderResume } from '../lib/api'
import { emptyData, uid } from './model'
import { ensureResume, newSyncState, syncPart, type SyncPart } from './sync'

const live = import.meta.env.ORBIT_LIVE ? describe : describe.skip

live('wizard sync (live server)', () => {
    it('builds a resume from wizard cards and renders a PDF', async () => {
        APIInstance.defaults.headers.common['Authorization'] =
            'Bearer dev:wizard-live'
        const d = emptyData()
        d.basics = {
            name: 'Test Student',
            college: 'NIT Trichy',
            degree: 'B.Tech.',
            department: 'Mechanical Engineering',
            gradYear: '2028',
            cpi: '8.5/10',
            rollNo: '',
            email: 't@nitt.edu',
            phone: '+91 90000 00000',
        }
        d.keyProjects = [
            {
                id: uid(),
                title: 'Line Follower',
                org: 'Robotics Club',
                timeline: '2025',
                tech: 'Arduino, C++',
                details: '- Built a line follower robot\n- Tuned the PID loop',
            },
        ]
        d.otherProjects = [
            {
                id: uid(),
                title: 'Weather CLI',
                org: 'Self Project',
                timeline: '2025',
                tech: 'Python',
                details: 'Wrote a small CLI that shows the forecast',
            },
        ]
        d.skills[0].skills = ['Python', 'C++']
        d.courses = [
            { id: uid(), category: 'Mechanical', courses: ['Thermodynamics'] },
        ]
        d.achievements = [
            { id: uid(), text: 'State rank 12 in an olympiad', year: '2023' },
        ]
        d.pors = [
            {
                id: uid(),
                role: 'Member',
                org: 'Robotics Club',
                duration: '2025',
                details: 'Organised a workshop',
            },
        ]

        const state = newSyncState()
        await ensureResume(state, d)
        const parts: SyncPart[] = [
            'basics',
            'education',
            'keyProjects',
            'otherProjects',
            'skills',
            'courses',
            'achievements',
            'pors',
            'experience',
        ]
        for (const p of parts) await syncPart(state, d, p)

        const resume = await getResume(state.resumeId!)
        const keys = resume.sections.map((s) => s.sectionType.key)
        expect(keys).toContain('other_projects')
        const kp = resume.sections.find(
            (s) => s.sectionType.key === 'key_projects'
        )!
        expect(kp.entries[0].generationStatus).toBe('done')

        // removing a card removes the entry
        d.otherProjects = []
        await syncPart(state, d, 'otherProjects')
        const again = await getResume(state.resumeId!)
        expect(
            again.sections.find((s) => s.sectionType.key === 'other_projects')
                ?.entries ?? []
        ).toHaveLength(0)

        const out = await renderResume(state.resumeId!)
        expect(out.latexCode).toContain('Line Follower')
        expect(out.latexCode).toContain('Test Student')
    }, 120000)
})
