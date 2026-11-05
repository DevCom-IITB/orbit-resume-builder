// Pushes the wizard's cards to the server as section entries, with ready-made
// content (no AI call), so the PDF preview works at every step.

import {
    addEntry,
    addSection,
    createResume,
    deleteEntry,
    getResume,
    listTemplates,
    updateEntry,
} from '../lib/api'
import type { Resume } from '../types/resume'
import {
    educationContent,
    experienceContent,
    experienceFilled,
    experienceRaw,
    headerContent,
    isIitb,
    mainEducationRow,
    porContent,
    porFilled,
    porRaw,
    projectContent,
    projectFilled,
    projectRaw,
    type WizardData,
} from './model'

export interface SyncState {
    resumeId: string | null
    sectionIds: Record<string, string>
    /** wizard card id -> server entry id */
    entryIds: Record<string, string>
}

export const newSyncState = (): SyncState => ({
    resumeId: null,
    sectionIds: {},
    entryIds: {},
})

function indexSections(state: SyncState, resume: Resume) {
    for (const s of resume.sections) state.sectionIds[s.sectionType.key] = s.id
}

/** Create the resume once the college is known; pick the template by it. */
export async function ensureResume(
    state: SyncState,
    data: WizardData
): Promise<Resume> {
    if (state.resumeId) return getResume(state.resumeId)
    const templates = await listTemplates()
    const wantFamily = isIitb(data.basics.college) ? 'iitb' : 'external'
    const template =
        templates.find((t) => t.family === wantFamily) ??
        templates.find((t) => t.family !== 'iitb') ??
        templates[0]
    const theme =
        template.availableThemes.find(
            (t) => t.key === template.defaultThemeKey
        ) ?? template.availableThemes[0]
    const title = data.basics.name.trim()
        ? `${data.basics.name.trim()} - Resume`
        : 'My Resume'
    const resume = await createResume({
        title,
        templateKey: template.key,
        visualThemeKey: theme.key,
        pages: 1,
    })
    state.resumeId = resume.id
    indexSections(state, resume)
    const header = resume.sections.find((s) => s.sectionType.key === 'header')
    if (header?.entries[0]) state.entryIds['header'] = header.entries[0].id
    return resume
}

async function ensureSection(state: SyncState, key: string): Promise<string> {
    if (state.sectionIds[key]) return state.sectionIds[key]
    const section = await addSection(state.resumeId!, key)
    state.sectionIds[key] = section.id
    return section.id
}

interface Item {
    id: string
    content: unknown
    raw: string
}

/** Make the server's entries for one section match `items` exactly. */
async function upsert(
    state: SyncState,
    sectionKey: string,
    items: Item[],
    prefix: string
) {
    if (items.length === 0 && !state.sectionIds[sectionKey]) return
    const sectionId = await ensureSection(state, sectionKey)
    const resumeId = state.resumeId!
    const keep = new Set(items.map((i) => `${prefix}${i.id}`))

    for (const [cardId, entryId] of Object.entries(state.entryIds)) {
        if (cardId.startsWith(prefix) && !keep.has(cardId)) {
            await deleteEntry(resumeId, sectionId, entryId)
            delete state.entryIds[cardId]
        }
    }
    for (const [order, item] of items.entries()) {
        const key = `${prefix}${item.id}`
        const existing = state.entryIds[key]
        if (existing) {
            await updateEntry(resumeId, sectionId, existing, {
                rawInput: item.raw,
                content: item.content,
                order,
            })
        } else {
            const created = await addEntry(
                resumeId,
                sectionId,
                item.raw,
                item.content
            )
            state.entryIds[key] = created.id
        }
    }
}

export type SyncPart =
    | 'basics'
    | 'education'
    | 'keyProjects'
    | 'otherProjects'
    | 'skills'
    | 'courses'
    | 'achievements'
    | 'pors'
    | 'experience'

export async function syncPart(
    state: SyncState,
    data: WizardData,
    part: SyncPart
) {
    if (!state.resumeId) return
    switch (part) {
        case 'basics': {
            const entry = state.entryIds['header']
            if (entry && state.sectionIds['header']) {
                await updateEntry(
                    state.resumeId,
                    state.sectionIds['header'],
                    entry,
                    {
                        rawInput: data.basics.name,
                        content: headerContent(data.basics),
                    }
                )
            }
            break
        }
        case 'education': {
            const rows = [
                {
                    id: 'main',
                    content: educationContent(mainEducationRow(data.basics)),
                    raw: data.basics.degree,
                },
                ...data.extraEdu
                    .filter((r) => r.institute.trim() || r.cpi.trim())
                    .map((r) => ({
                        id: r.id,
                        content: educationContent(r),
                        raw: r.examination,
                    })),
            ]
            await upsert(state, 'education', rows, 'edu:')
            break
        }
        case 'keyProjects':
            await upsert(
                state,
                'key_projects',
                data.keyProjects.filter(projectFilled).map((p) => ({
                    id: p.id,
                    content: projectContent(p),
                    raw: projectRaw(p),
                })),
                'kp:'
            )
            break
        case 'otherProjects':
            await upsert(
                state,
                'other_projects',
                data.otherProjects.filter(projectFilled).map((p) => ({
                    id: p.id,
                    content: projectContent(p),
                    raw: projectRaw(p),
                })),
                'op:'
            )
            break
        case 'skills':
            await upsert(
                state,
                'technical_skills',
                data.skills
                    .filter((s) => s.skills.length > 0)
                    .map((s) => ({
                        id: s.id,
                        content: {
                            category: s.category.trim() || 'Skills',
                            skills: s.skills,
                        },
                        raw: `${s.category}: ${s.skills.join(', ')}`,
                    })),
                'sk:'
            )
            break
        case 'courses':
            await upsert(
                state,
                'courses',
                data.courses
                    .filter((c) => c.courses.length > 0)
                    .map((c) => ({
                        id: c.id,
                        content: {
                            category: c.category.trim() || 'Courses',
                            courses: c.courses,
                        },
                        raw: `${c.category}: ${c.courses.join(', ')}`,
                    })),
                'co:'
            )
            break
        case 'achievements':
            await upsert(
                state,
                'scholastic_achievements',
                data.achievements
                    .filter((a) => a.text.trim())
                    .map((a) => ({
                        id: a.id,
                        content: { text: a.text.trim(), year: a.year.trim() },
                        raw: a.text,
                    })),
                'ac:'
            )
            break
        case 'pors':
            await upsert(
                state,
                'positions_of_responsibility',
                data.pors.filter(porFilled).map((p) => ({
                    id: p.id,
                    content: porContent(p),
                    raw: porRaw(p),
                })),
                'po:'
            )
            break
        case 'experience':
            await upsert(
                state,
                'professional_experience',
                data.experience.filter(experienceFilled).map((e) => ({
                    id: e.id,
                    content: experienceContent(e),
                    raw: experienceRaw(e),
                })),
                'ex:'
            )
            break
    }
}
