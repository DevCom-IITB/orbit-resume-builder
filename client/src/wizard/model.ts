// Pure data model for the new-resume wizard: what a student types, and how it
// becomes the section JSON the server and LaTeX converters expect.

export type Goal = 'placement' | 'internship' | 'higher' | 'unsure'

export interface Basics {
    name: string
    college: string
    degree: string
    department: string
    gradYear: string
    cpi: string
    rollNo: string
    email: string
    phone: string
}

export interface EduRow {
    id: string
    examination: string
    university: string
    institute: string
    year: string
    cpi: string
}

export interface ProjectCard {
    id: string
    title: string
    org: string
    timeline: string
    tech: string
    details: string
}

export interface SkillRow {
    id: string
    category: string
    skills: string[]
}

export interface CourseRow {
    id: string
    category: string
    courses: string[]
}

export interface Achievement {
    id: string
    text: string
    year: string
}

export interface PorCard {
    id: string
    role: string
    org: string
    duration: string
    details: string
}

export interface ExpCard {
    id: string
    title: string
    org: string
    location: string
    timeline: string
    details: string
}

export interface WizardData {
    goal: Goal
    basics: Basics
    extraEdu: EduRow[]
    keyProjects: ProjectCard[]
    otherProjects: ProjectCard[]
    skills: SkillRow[]
    courses: CourseRow[]
    achievements: Achievement[]
    pors: PorCard[]
    experience: ExpCard[]
}

let counter = 0
export const uid = () =>
    `c${Date.now().toString(36)}${(counter++).toString(36)}`

export const emptyBasics = (): Basics => ({
    name: '',
    college: '',
    degree: '',
    department: '',
    gradYear: '',
    cpi: '',
    rollNo: '',
    email: '',
    phone: '',
})

export const emptyProject = (): ProjectCard => ({
    id: uid(),
    title: '',
    org: '',
    timeline: '',
    tech: '',
    details: '',
})

export const emptyData = (): WizardData => ({
    goal: 'placement',
    basics: emptyBasics(),
    extraEdu: [
        {
            id: uid(),
            examination: 'Class XII',
            university: '',
            institute: '',
            year: '',
            cpi: '',
        },
        {
            id: uid(),
            examination: 'Class X',
            university: '',
            institute: '',
            year: '',
            cpi: '',
        },
    ],
    keyProjects: [emptyProject()],
    otherProjects: [],
    skills: [
        { id: uid(), category: 'Languages', skills: [] },
        { id: uid(), category: 'Frameworks & Libraries', skills: [] },
        { id: uid(), category: 'Tools', skills: [] },
    ],
    courses: [],
    achievements: [],
    pors: [],
    experience: [],
})

/** One bullet per non-empty line; strips list markers the student may have typed. */
export function toBullets(text: string): string[] {
    return text
        .split('\n')
        .map((l) => l.replace(/^\s*[-•*·]+\s*/, '').trim())
        .filter(Boolean)
}

export const isIitb = (college: string) => /bombay|iitb/i.test(college)

export function headerContent(b: Basics) {
    return {
        name: b.name.trim(),
        roll_no: b.rollNo.trim(),
        department: b.department.trim(),
        degree: b.degree.trim(),
        institution: b.college.trim(),
        gender: '',
        email: b.email.trim(),
        phone: b.phone.trim(),
    }
}

export function mainEducationRow(b: Basics) {
    return {
        examination: b.degree.trim(),
        university: b.college.trim(),
        institute: b.college.trim(),
        year: b.gradYear.trim(),
        cpi: b.cpi.trim(),
    }
}

export const educationContent = (
    r: Pick<EduRow, 'examination' | 'university' | 'institute' | 'year' | 'cpi'>
) => ({
    examination: r.examination.trim(),
    university: r.university.trim(),
    institute: r.institute.trim(),
    year: r.year.trim(),
    cpi: r.cpi.trim(),
})

export const projectContent = (p: ProjectCard) => ({
    title: p.title.trim(),
    organization: p.org.trim(),
    summary: p.tech.trim() ? `Tech: ${p.tech.trim()}` : '',
    timeline: p.timeline.trim(),
    bullets: toBullets(p.details),
})

export const porContent = (p: PorCard) => ({
    role: p.role.trim(),
    organization: p.org.trim(),
    duration: p.duration.trim(),
    summary: '',
    bullets: toBullets(p.details),
})

export const experienceContent = (e: ExpCard) => ({
    title: e.title.trim(),
    organization: e.org.trim(),
    location: e.location.trim(),
    timeline: e.timeline.trim(),
    summary: '',
    bullets: toBullets(e.details),
})

/** Plain-language description of a card, used as the AI's raw input. */
export function rawInputFor(fields: Array<[string, string]>): string {
    return fields
        .filter(([, v]) => v.trim())
        .map(([k, v]) => `${k}: ${v.trim()}`)
        .join('\n')
}

export const projectRaw = (p: ProjectCard) =>
    rawInputFor([
        ['Project', p.title],
        ['Guide / course / context', p.org],
        ['Timeline', p.timeline],
        ['Technologies', p.tech],
        ['What I did', p.details],
    ])

export const porRaw = (p: PorCard) =>
    rawInputFor([
        ['Role', p.role],
        ['Organisation', p.org],
        ['Duration', p.duration],
        ['What I did', p.details],
    ])

export const experienceRaw = (e: ExpCard) =>
    rawInputFor([
        ['Role', e.title],
        ['Organisation', e.org],
        ['Location', e.location],
        ['Timeline', e.timeline],
        ['What I did', e.details],
    ])

export const projectFilled = (p: ProjectCard) => Boolean(p.title.trim())
export const porFilled = (p: PorCard) => Boolean(p.role.trim())
export const experienceFilled = (e: ExpCard) => Boolean(e.title.trim())

/** How many of the core things a recruiter looks for are present (0-100). */
export function completeness(d: WizardData): number {
    const checks = [
        d.basics.name.trim() && d.basics.email.trim(),
        d.basics.college.trim() && d.basics.degree.trim(),
        d.basics.cpi.trim(),
        d.keyProjects.some(projectFilled),
        d.keyProjects.some(
            (p) => projectFilled(p) && toBullets(p.details).length >= 2
        ),
        d.skills.some((s) => s.skills.length > 0),
        d.courses.some((c) => c.courses.length > 0),
        d.achievements.some((a) => a.text.trim()),
        d.pors.some(porFilled) || d.experience.some(experienceFilled),
    ]
    return Math.round((checks.filter(Boolean).length / checks.length) * 100)
}

/** The single most useful thing left to add, in plain words. */
export function nextBestStep(d: WizardData): string {
    if (!d.basics.name.trim() || !d.basics.email.trim())
        return 'Add your name and email so recruiters can reach you.'
    if (!d.basics.cpi.trim())
        return 'Add your CPI or percentage. Campus recruiters filter on it.'
    if (!d.keyProjects.some(projectFilled))
        return 'Add one project. Even a course project counts.'
    if (
        !d.keyProjects.some(
            (p) => projectFilled(p) && toBullets(p.details).length >= 2
        )
    )
        return 'Write at least two lines about what you did in your best project.'
    if (!d.skills.some((s) => s.skills.length > 0))
        return 'Pick the languages and tools you know.'
    if (!d.achievements.some((a) => a.text.trim()))
        return 'Add a rank, scholarship or award if you have one.'
    if (!d.pors.some(porFilled)) return 'Add a club, team or council role.'
    return 'Looking good. Review it and download.'
}

/** Plain-language feedback on a list of bullet lines. Aim: 2 to 4 points, each filling one to two lines of the page. */
export function bulletFeedback(
    lines: string[],
    kind: 'bullets' | 'achievement' = 'bullets'
): string[] {
    const ls = lines.map((l) => l.trim()).filter(Boolean)
    const tips: string[] = []
    if (kind === 'achievement') {
        const t = ls[0] ?? ''
        if (!t) return ['Write what you achieved.']
        if (t.length < 30)
            tips.push(
                'This is very short. Add the exam or contest, your rank or score, and how many took part.'
            )
        if (!/\d/.test(t))
            tips.push('Add a rank, score or percentile if you have one.')
        return tips
    }
    if (ls.length === 0)
        return ['Write at least two points about what you did.']
    if (ls.length < 2)
        tips.push(
            'Add a second point. Two to four points per entry fill the page well.'
        )
    ls.forEach((l, i) => {
        const w = l.split(/\s+/).length
        if (w < 10)
            tips.push(
                `Point ${i + 1} is very short (${w} words). Say what you built, how, and what came out of it.`
            )
        else if (l.length < 75)
            tips.push(
                `Point ${i + 1} fills less than one line. Add a detail or a number.`
            )
    })
    if (!ls.some((l) => /\d/.test(l)))
        tips.push(
            'Add a number if you know one: users, speed, accuracy, team size.'
        )
    return tips
}

/** Pulls plain text out of whatever the AI returned for an entry. */
export function entryText(content: unknown): string {
    const item = (Array.isArray(content) ? content[0] : content) as
        | Record<string, unknown>
        | undefined
    if (!item) return ''
    const b = item.bullets
    if (Array.isArray(b))
        return b
            .map((x) =>
                typeof x === 'string'
                    ? x
                    : String((x as { text?: string })?.text ?? '')
            )
            .filter(Boolean)
            .join('\n')
    return typeof item.text === 'string' ? item.text : ''
}
