import artWrite from '../assets/svg/intro-page-1.svg'
import artAi from '../assets/svg/intro-page-2.svg'
import artEdit from '../assets/svg/intro-page-3.svg'
import artPdf from '../assets/svg/intro-page-4.svg'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
    LLMGenerationError,
    createResume,
    extractResumeText,
    generateEntry,
    listTemplates,
    patchResume,
    renderResume,
} from '../lib/api'
import {
    COLLEGES,
    COURSE_SUGGESTIONS,
    DEGREES,
    DEPARTMENTS,
    PROJECT_EXAMPLE,
    SKILL_SUGGESTIONS,
} from './data'
import {
    completeness,
    emptyData,
    emptyProject,
    isIitb,
    nextBestStep,
    uid,
    type ExpCard,
    type Goal,
    type PorCard,
    type ProjectCard,
    type WizardData,
    entryText,
} from './model'
import {
    ensureResume,
    newSyncState,
    syncPart,
    type SyncPart,
    type SyncState,
} from './sync'
import EntryAssist from './EntryAssist'
import TemplateGallery from '../components/editor-panel/TemplateGallery'
import './wizard.css'
import CopyPromptButton from '../components/editor-panel/CopyPromptButton'

type StepKey =
    | 'goal'
    | 'start'
    | 'basics'
    | 'education'
    | 'projects'
    | 'other'
    | 'skills'
    | 'courses'
    | 'achievements'
    | 'pors'
    | 'experience'
    | 'review'

const STEPS: {
    key: StepKey
    label: string
    optional?: boolean
    part?: SyncPart
}[] = [
    { key: 'goal', label: 'Goal' },
    { key: 'start', label: 'Start' },
    { key: 'basics', label: 'About you', part: 'basics' },
    { key: 'education', label: 'Education', part: 'education', optional: true },
    { key: 'projects', label: 'Key projects', part: 'keyProjects' },
    {
        key: 'other',
        label: 'Other projects',
        part: 'otherProjects',
        optional: true,
    },
    { key: 'skills', label: 'Skills', part: 'skills' },
    { key: 'courses', label: 'Courses', part: 'courses', optional: true },
    {
        key: 'achievements',
        label: 'Achievements',
        part: 'achievements',
        optional: true,
    },
    { key: 'pors', label: 'Clubs and roles', part: 'pors', optional: true },
    {
        key: 'experience',
        label: 'Experience',
        part: 'experience',
        optional: true,
    },
    { key: 'review', label: 'Review' },
]

const GOALS: { key: Goal; title: string; blurb: string }[] = [
    {
        key: 'placement',
        title: 'Campus placements',
        blurb: 'One page, grades first, projects and skills.',
    },
    {
        key: 'internship',
        title: 'Internships',
        blurb: 'Projects and skills up front, short and sharp.',
    },
    {
        key: 'higher',
        title: 'Higher studies or research',
        blurb: 'Grades, courses and research-style projects.',
    },
    {
        key: 'unsure',
        title: 'Not sure yet',
        blurb: 'Start with the basics, decide later.',
    },
]

const SAMPLE: Partial<WizardData> = {
    basics: {
        name: 'Aarav Sharma',
        college: 'IIT Bombay',
        degree: 'B.Tech.',
        department: 'Computer Science and Engineering',
        gradYear: '2028',
        cpi: '8.9/10',
        rollNo: '24B0000',
        email: 'aarav.sharma@iitb.ac.in',
        phone: '+91 98765 43210',
    },
}

function Field(props: {
    label: string
    value: string
    onChange: (v: string) => void
    placeholder?: string
    list?: string
    type?: string
    hint?: string
    wide?: boolean
}) {
    const id = useId()
    return (
        <label
            className={`wz-field${props.wide ? ' wz-field--wide' : ''}`}
            htmlFor={id}
        >
            <span>{props.label}</span>
            <input
                id={id}
                type={props.type ?? 'text'}
                value={props.value}
                list={props.list}
                placeholder={props.placeholder}
                onChange={(e) => props.onChange(e.target.value)}
            />
            {props.hint && <small>{props.hint}</small>}
        </label>
    )
}

function TextArea(props: {
    label: string
    value: string
    onChange: (v: string) => void
    placeholder?: string
    hint?: string
    rows?: number
}) {
    const id = useId()
    return (
        <label className="wz-field wz-field--wide" htmlFor={id}>
            <span>{props.label}</span>
            <textarea
                id={id}
                rows={props.rows ?? 4}
                value={props.value}
                placeholder={props.placeholder}
                onChange={(e) => props.onChange(e.target.value)}
            />
            {props.hint && <small>{props.hint}</small>}
        </label>
    )
}

/** Tap suggestions or type your own and press Enter. */
function Chips(props: {
    values: string[]
    onChange: (v: string[]) => void
    suggestions: string[]
    placeholder: string
}) {
    const [text, setText] = useState('')
    const add = (v: string) => {
        const t = v.trim()
        if (t && !props.values.includes(t)) props.onChange([...props.values, t])
        setText('')
    }
    return (
        <div className="wz-chips">
            <div className="wz-chips__selected">
                {props.values.map((v) => (
                    <button
                        key={v}
                        type="button"
                        className="wz-chip wz-chip--on"
                        onClick={() =>
                            props.onChange(props.values.filter((x) => x !== v))
                        }
                        aria-label={`Remove ${v}`}
                    >
                        {v} ×
                    </button>
                ))}
                <input
                    value={text}
                    placeholder={props.placeholder}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault()
                            add(text)
                        }
                    }}
                    onBlur={() => add(text)}
                />
            </div>
            <div className="wz-chips__suggest">
                {props.suggestions
                    .filter((s) => !props.values.includes(s))
                    .map((s) => (
                        <button
                            key={s}
                            type="button"
                            className="wz-chip"
                            onClick={() => add(s)}
                        >
                            + {s}
                        </button>
                    ))}
            </div>
        </div>
    )
}

function RemoveButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            className="wz-link wz-link--danger"
            onClick={onClick}
        >
            Remove
        </button>
    )
}

function Wizard() {
    const navigate = useNavigate()
    const [step, setStep] = useState(0)
    const [data, setData] = useState<WizardData>(emptyData)
    const [busy, setBusy] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [previewUrl, setPreviewUrl] = useState<string | null>(null)
    const [previewState, setPreviewState] = useState<
        'idle' | 'loading' | 'error'
    >('idle')
    const [mode, setMode] = useState<'choose' | 'paste' | 'upload'>('choose')
    const [pasteText, setPasteText] = useState('')
    const [pages, setPages] = useState(1)
    const [polish, setPolish] = useState<string | null>(null)
    const [gallery, setGallery] = useState(false)
    const [resumeId, setResumeId] = useState<string | null>(null)
    const sync = useRef<SyncState>(newSyncState())

    const current = STEPS[step]
    const set = useCallback(
        <K extends keyof WizardData>(key: K, value: WizardData[K]) => {
            setData((d) => ({ ...d, [key]: value }))
        },
        []
    )
    const setBasics = (patch: Partial<WizardData['basics']>) =>
        set('basics', { ...data.basics, ...patch })

    const percent = completeness(data)
    const minutesLeft = Math.max(1, Math.round((STEPS.length - step) * 0.7))

    const refreshPreview = useCallback(async () => {
        if (!sync.current.resumeId) return
        setPreviewState('loading')
        try {
            const out = await renderResume(sync.current.resumeId)
            setPreviewUrl((prev) => {
                if (prev) URL.revokeObjectURL(prev)
                return out.pdfUrl
            })
            setPreviewState('idle')
        } catch {
            setPreviewState('error')
        }
    }, [])

    useEffect(
        () => () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl)
        },
        [previewUrl]
    )

    const errorText = (err: unknown) => {
        if (err instanceof LLMGenerationError) return err.payload.message
        const e = err as {
            response?: { data?: { error?: string; message?: string } }
        }
        return (
            e?.response?.data?.message ||
            e?.response?.data?.error ||
            'Something went wrong. Please try again.'
        )
    }

    const goNext = async () => {
        setError(null)
        const s = STEPS[step]
        try {
            if (s.key === 'basics') {
                if (!data.basics.name.trim() || !data.basics.college.trim()) {
                    setError('Add your name and college to continue.')
                    return
                }
                setBusy('Setting up your resume…')
                const created = await ensureResume(sync.current, data)
                setResumeId(created.id)
                await syncPart(sync.current, data, 'basics')
                await syncPart(sync.current, data, 'education')
                await refreshPreview()
            } else if (s.part && sync.current.resumeId) {
                setBusy('Saving…')
                await syncPart(sync.current, data, s.part)
                void refreshPreview()
            }
            setStep((n) => Math.min(n + 1, STEPS.length - 1))
        } catch (err) {
            setError(errorText(err))
        } finally {
            setBusy(null)
        }
    }

    const goBack = () => {
        setError(null)
        setStep((n) => Math.max(0, n - 1))
        if (step === 2) setMode('choose')
    }

    const importText = async (text: string) => {
        setError(null)
        setBusy('Reading your resume with AI. This takes about 20 seconds…')
        try {
            const templates = await listTemplates()
            const template =
                templates.find((t) => t.family !== 'iitb') ?? templates[0]
            const resume = await createResume({
                title: 'Imported Resume',
                templateKey: template.key,
                visualThemeKey: (
                    template.availableThemes.find(
                        (t) => t.key === template.defaultThemeKey
                    ) ?? template.availableThemes[0]
                ).key,
                pages: 1,
                importContent: text,
            })
            navigate(`/editor/${resume.id}`)
        } catch (err) {
            setError(errorText(err))
        } finally {
            setBusy(null)
        }
    }

    const onFile = async (file: File | undefined) => {
        if (!file) return
        setError(null)
        setBusy('Reading your file…')
        try {
            const text = await extractResumeText(file)
            await importText(text)
        } catch (err) {
            setBusy(null)
            setError(errorText(err))
        }
    }

    const useExample = () => {
        setData((d) => ({
            ...d,
            ...SAMPLE,
            keyProjects: [{ ...emptyProject(), ...PROJECT_EXAMPLE }],
            skills: d.skills.map((s) => ({
                ...s,
                skills: SKILL_SUGGESTIONS[s.category]?.slice(0, 4) ?? [],
            })),
        }))
        setStep(2)
    }

    /** Saves one card, asks the AI to polish it, and returns the new text for that card. */
    const improveEntry = async (
        part: SyncPart,
        prefix: 'kp' | 'op' | 'po' | 'ex' | 'ac',
        sectionKey: string,
        id: string
    ): Promise<string> => {
        try {
            if (!sync.current.resumeId)
                throw new Error('Finish the first step to set up your resume.')
            await syncPart(sync.current, data, part)
            const entryId = sync.current.entryIds[`${prefix}:${id}`]
            if (!entryId)
                throw new Error('Write a few words first, then try again.')
            const out = await generateEntry(
                sync.current.resumeId,
                sync.current.sectionIds[sectionKey],
                entryId
            )
            void refreshPreview()
            return entryText(out.content)
        } catch (err) {
            if (err instanceof LLMGenerationError && err.payload.retryAfter)
                throw new Error(
                    `${err.payload.message} Try again in ${Math.ceil(err.payload.retryAfter / 60)} min.`,
                    { cause: err }
                )
            throw err instanceof Error ? err : new Error(errorText(err))
        }
    }

    const polishAll = async () => {
        setError(null)
        const ids = sync.current.entryIds
        const targets = Object.entries(ids).filter(([k]) =>
            /^(kp|op|po|ex):/.test(k)
        )
        let done = 0
        try {
            for (const [key, entryId] of targets) {
                setPolish(`Polishing ${done + 1} of ${targets.length}…`)
                const sectionKey = {
                    kp: 'key_projects',
                    op: 'other_projects',
                    po: 'positions_of_responsibility',
                    ex: 'professional_experience',
                }[key.split(':')[0] as 'kp']
                await generateEntry(
                    sync.current.resumeId!,
                    sync.current.sectionIds[sectionKey],
                    entryId
                )
                done += 1
            }
            await refreshPreview()
        } catch (err) {
            setError(
                err instanceof LLMGenerationError && err.payload.retryAfter
                    ? `${err.payload.message} Try again in ${Math.ceil(err.payload.retryAfter / 60)} min. Your resume is saved as you wrote it.`
                    : errorText(err)
            )
        } finally {
            setPolish(null)
        }
    }

    const setPageCount = async (n: number) => {
        setPages(n)
        if (sync.current.resumeId) {
            try {
                await patchResume(sync.current.resumeId, { pages: n })
                void refreshPreview()
            } catch (err) {
                setError(errorText(err))
            }
        }
    }

    const finish = () => navigate(`/editor/${sync.current.resumeId}`)

    // ---- step bodies ---------------------------------------------------------

    const body = useMemo<ReactNode>(() => {
        switch (current.key) {
            case 'goal':
                return (
                    <>
                        <h1>What is this resume for?</h1>
                        <p className="wz-lead">
                            This sets the order and tone. You can change it any
                            time.
                        </p>
                        <div className="wz-grid">
                            {GOALS.map((g) => (
                                <button
                                    key={g.key}
                                    type="button"
                                    className={`wz-tile${data.goal === g.key ? ' wz-tile--on' : ''}`}
                                    onClick={() => {
                                        set('goal', g.key)
                                        setStep(1)
                                    }}
                                >
                                    <strong>{g.title}</strong>
                                    <span>{g.blurb}</span>
                                </button>
                            ))}
                        </div>
                    </>
                )
            case 'start':
                return (
                    <>
                        <h1>How do you want to start?</h1>
                        <p className="wz-lead">
                            Pick whatever is quickest. About 10 minutes for a
                            full first draft.
                        </p>
                        {mode === 'choose' && (
                            <div className="wz-grid wz-grid--four">
                                <button
                                    type="button"
                                    className="wz-tile"
                                    onClick={() => setStep(2)}
                                >
                                    <img
                                        className="wz-tile__art"
                                        src={artWrite}
                                        alt=""
                                    />
                                    <strong>Start fresh</strong>
                                    <span>
                                        Answer a few simple questions, one at a
                                        time.
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    className="wz-tile"
                                    onClick={useExample}
                                >
                                    <img
                                        className="wz-tile__art"
                                        src={artEdit}
                                        alt=""
                                    />
                                    <strong>Edit an example</strong>
                                    <span>
                                        Fill in a sample resume and change it to
                                        yours.
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    className="wz-tile"
                                    onClick={() => setMode('upload')}
                                >
                                    <img
                                        className="wz-tile__art"
                                        src={artPdf}
                                        alt=""
                                    />
                                    <strong>Upload my old resume</strong>
                                    <span>
                                        PDF or Word. AI reads it and fills the
                                        sections.
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    className="wz-tile"
                                    onClick={() => setMode('paste')}
                                >
                                    <img
                                        className="wz-tile__art"
                                        src={artAi}
                                        alt=""
                                    />
                                    <strong>Paste text</strong>
                                    <span>
                                        Paste your resume or LaTeX and AI sorts
                                        it out.
                                    </span>
                                </button>
                            </div>
                        )}
                        {mode === 'upload' && (
                            <div
                                className="wz-drop"
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                    e.preventDefault()
                                    void onFile(e.dataTransfer.files[0])
                                }}
                            >
                                <p>Drop your resume here, or</p>
                                <label className="wz-btn wz-btn--primary">
                                    Choose a file
                                    <input
                                        type="file"
                                        hidden
                                        accept=".pdf,.docx,.txt,.tex"
                                        onChange={(e) =>
                                            void onFile(e.target.files?.[0])
                                        }
                                    />
                                </label>
                                <small>
                                    PDF, DOCX or text, up to 5 MB. Scanned
                                    images are not supported yet.
                                </small>
                                <button
                                    type="button"
                                    className="wz-link"
                                    onClick={() => setMode('choose')}
                                >
                                    Back
                                </button>
                            </div>
                        )}
                        {mode === 'paste' && (
                            <>
                                <TextArea
                                    label="Paste your resume"
                                    value={pasteText}
                                    onChange={setPasteText}
                                    rows={12}
                                    placeholder="Paste plain text or LaTeX here"
                                />
                                <div className="wz-row">
                                    <button
                                        type="button"
                                        className="wz-btn"
                                        onClick={() => setMode('choose')}
                                    >
                                        Back
                                    </button>
                                    <button
                                        type="button"
                                        className="wz-btn wz-btn--primary"
                                        disabled={pasteText.trim().length < 30}
                                        onClick={() =>
                                            void importText(pasteText.trim())
                                        }
                                    >
                                        Import with AI
                                    </button>
                                </div>
                            </>
                        )}
                        <p className="wz-tip">
                            Have projects on GitHub? Finish this walkthrough,
                            then use Import from GitHub in the editor's Key
                            Projects.
                        </p>
                    </>
                )
            case 'basics': {
                const b = data.basics
                return (
                    <>
                        <h1>Let's start with you</h1>
                        <p className="wz-lead">
                            This goes at the top of your resume.
                        </p>
                        <div className="wz-form">
                            <Field
                                label="Full name"
                                value={b.name}
                                onChange={(v) => setBasics({ name: v })}
                                placeholder="Aarav Sharma"
                                wide
                            />
                            <Field
                                label="College"
                                value={b.college}
                                list="wz-colleges"
                                onChange={(v) => setBasics({ college: v })}
                                placeholder="Start typing, e.g. IIT Bombay"
                                wide
                            />
                            <Field
                                label="Degree"
                                value={b.degree}
                                list="wz-degrees"
                                onChange={(v) => setBasics({ degree: v })}
                                placeholder="B.Tech."
                            />
                            <Field
                                label="Graduating in"
                                value={b.gradYear}
                                onChange={(v) => setBasics({ gradYear: v })}
                                placeholder="2028"
                            />
                            <Field
                                label="Department"
                                value={b.department}
                                list="wz-depts"
                                onChange={(v) => setBasics({ department: v })}
                                placeholder="Computer Science and Engineering"
                                wide
                            />
                            <Field
                                label="CPI / CGPA / percentage"
                                value={b.cpi}
                                onChange={(v) => setBasics({ cpi: v })}
                                placeholder="8.9/10"
                            />
                            {isIitb(b.college) && (
                                <Field
                                    label="Roll number"
                                    value={b.rollNo}
                                    onChange={(v) => setBasics({ rollNo: v })}
                                    placeholder="24B0000"
                                />
                            )}
                            <Field
                                label="Email"
                                type="email"
                                value={b.email}
                                onChange={(v) => setBasics({ email: v })}
                                placeholder="you@college.ac.in"
                            />
                            <Field
                                label="Phone"
                                value={b.phone}
                                onChange={(v) => setBasics({ phone: v })}
                                placeholder="+91 98765 43210"
                            />
                        </div>
                        <datalist id="wz-colleges">
                            {COLLEGES.map((c) => (
                                <option key={c} value={c} />
                            ))}
                        </datalist>
                        <datalist id="wz-degrees">
                            {DEGREES.map((c) => (
                                <option key={c} value={c} />
                            ))}
                        </datalist>
                        <datalist id="wz-depts">
                            {DEPARTMENTS.map((c) => (
                                <option key={c} value={c} />
                            ))}
                        </datalist>
                    </>
                )
            }
            case 'education':
                return (
                    <>
                        <h1>School results</h1>
                        <p className="wz-lead">
                            Class XII and X marks. Skip anything you do not want
                            to show.
                        </p>
                        {data.extraEdu.map((r, i) => (
                            <div className="wz-card" key={r.id}>
                                <strong>{r.examination}</strong>
                                <div className="wz-form">
                                    <Field
                                        label="Board"
                                        value={r.university}
                                        onChange={(v) =>
                                            set(
                                                'extraEdu',
                                                data.extraEdu.map((x, j) =>
                                                    j === i
                                                        ? {
                                                              ...x,
                                                              university: v,
                                                          }
                                                        : x
                                                )
                                            )
                                        }
                                        placeholder="CBSE"
                                    />
                                    <Field
                                        label="School"
                                        value={r.institute}
                                        onChange={(v) =>
                                            set(
                                                'extraEdu',
                                                data.extraEdu.map((x, j) =>
                                                    j === i
                                                        ? { ...x, institute: v }
                                                        : x
                                                )
                                            )
                                        }
                                        placeholder="School name"
                                    />
                                    <Field
                                        label="Year"
                                        value={r.year}
                                        onChange={(v) =>
                                            set(
                                                'extraEdu',
                                                data.extraEdu.map((x, j) =>
                                                    j === i
                                                        ? { ...x, year: v }
                                                        : x
                                                )
                                            )
                                        }
                                        placeholder="2024"
                                    />
                                    <Field
                                        label="Marks"
                                        value={r.cpi}
                                        onChange={(v) =>
                                            set(
                                                'extraEdu',
                                                data.extraEdu.map((x, j) =>
                                                    j === i
                                                        ? { ...x, cpi: v }
                                                        : x
                                                )
                                            )
                                        }
                                        placeholder="95.2%"
                                    />
                                </div>
                            </div>
                        ))}
                    </>
                )
            case 'projects':
            case 'other': {
                const key =
                    current.key === 'projects' ? 'keyProjects' : 'otherProjects'
                const list: ProjectCard[] = data[key]
                const upd = (i: number, patch: Partial<ProjectCard>) =>
                    set(
                        key,
                        list.map((x, j) => (j === i ? { ...x, ...patch } : x))
                    )
                return (
                    <>
                        <div className="wz-section-head">
                            <h1>
                                {key === 'keyProjects'
                                    ? 'Your best projects'
                                    : 'Smaller projects'}
                            </h1>
                            <CopyPromptButton
                                sectionKey={
                                    key === 'keyProjects'
                                        ? 'key_projects'
                                        : 'other_projects'
                                }
                                variant="wizard"
                            />
                        </div>
                        <p className="wz-lead">
                            {key === 'keyProjects'
                                ? 'Pick the 2 or 3 you are proudest of. Course projects and hackathons count. Write what you did in plain words, one line each.'
                                : 'Side projects, course assignments, hackathon builds. One or two lines each is enough.'}
                        </p>
                        {list.map((p, i) => (
                            <div className="wz-card" key={p.id}>
                                <div className="wz-card__head">
                                    <strong>Project {i + 1}</strong>
                                    <RemoveButton
                                        onClick={() =>
                                            set(
                                                key,
                                                list.filter((_, j) => j !== i)
                                            )
                                        }
                                    />
                                </div>
                                <div className="wz-form">
                                    <Field
                                        label="Project name"
                                        value={p.title}
                                        onChange={(v) => upd(i, { title: v })}
                                        placeholder={PROJECT_EXAMPLE.title}
                                        wide
                                    />
                                    <Field
                                        label="Guide, course or 'Self Project'"
                                        value={p.org}
                                        onChange={(v) => upd(i, { org: v })}
                                        placeholder={PROJECT_EXAMPLE.org}
                                    />
                                    <Field
                                        label="When"
                                        value={p.timeline}
                                        onChange={(v) =>
                                            upd(i, { timeline: v })
                                        }
                                        placeholder={PROJECT_EXAMPLE.timeline}
                                    />
                                    <Field
                                        label="Technologies used"
                                        value={p.tech}
                                        onChange={(v) => upd(i, { tech: v })}
                                        placeholder={PROJECT_EXAMPLE.tech}
                                        wide
                                    />
                                    <TextArea
                                        label="What did you do? One line per point"
                                        value={p.details}
                                        onChange={(v) => upd(i, { details: v })}
                                        placeholder={PROJECT_EXAMPLE.details}
                                        hint="Say what you built, how, and any number you know: users, speed, accuracy. Do not invent numbers."
                                    />
                                </div>
                                <EntryAssist
                                    sectionKey={
                                        key === 'keyProjects'
                                            ? 'key_projects'
                                            : 'other_projects'
                                    }
                                    text={p.details}
                                    query={`${p.title} ${p.tech} ${p.details}`}
                                    onImprove={() =>
                                        improveEntry(
                                            key === 'keyProjects'
                                                ? 'keyProjects'
                                                : 'otherProjects',
                                            key === 'keyProjects' ? 'kp' : 'op',
                                            key === 'keyProjects'
                                                ? 'key_projects'
                                                : 'other_projects',
                                            p.id
                                        )
                                    }
                                    onApply={(t) => upd(i, { details: t })}
                                />
                            </div>
                        ))}
                        <button
                            type="button"
                            className="wz-btn"
                            onClick={() => set(key, [...list, emptyProject()])}
                        >
                            + Add {list.length ? 'another' : 'a'} project
                        </button>
                    </>
                )
            }
            case 'skills':
                return (
                    <>
                        <h1>What do you know?</h1>
                        <p className="wz-lead">
                            Tap to add, or type your own and press Enter.
                        </p>
                        {data.skills.map((row, i) => (
                            <div className="wz-card" key={row.id}>
                                <strong>{row.category}</strong>
                                <Chips
                                    values={row.skills}
                                    suggestions={
                                        SKILL_SUGGESTIONS[row.category] ?? []
                                    }
                                    placeholder="Add more…"
                                    onChange={(v) =>
                                        set(
                                            'skills',
                                            data.skills.map((x, j) =>
                                                j === i
                                                    ? { ...x, skills: v }
                                                    : x
                                            )
                                        )
                                    }
                                />
                            </div>
                        ))}
                    </>
                )
            case 'courses':
                return (
                    <>
                        <h1>Courses you have taken</h1>
                        <p className="wz-lead">
                            Pick the ones relevant to where you are applying.
                        </p>
                        {Object.keys(COURSE_SUGGESTIONS).map((cat) => {
                            const row = data.courses.find(
                                (c) => c.category === cat
                            )
                            const values = row?.courses ?? []
                            const update = (v: string[]) => {
                                if (row)
                                    set(
                                        'courses',
                                        data.courses.map((c) =>
                                            c.category === cat
                                                ? { ...c, courses: v }
                                                : c
                                        )
                                    )
                                else
                                    set('courses', [
                                        ...data.courses,
                                        {
                                            id: uid(),
                                            category: cat,
                                            courses: v,
                                        },
                                    ])
                            }
                            return (
                                <div className="wz-card" key={cat}>
                                    <strong>{cat}</strong>
                                    <Chips
                                        values={values}
                                        suggestions={COURSE_SUGGESTIONS[cat]}
                                        placeholder="Add a course…"
                                        onChange={update}
                                    />
                                </div>
                            )
                        })}
                    </>
                )
            case 'achievements':
                return (
                    <>
                        <h1>Achievements</h1>
                        <p className="wz-lead">
                            Ranks, scholarships, olympiads, awards. One per
                            line.
                        </p>
                        {data.achievements.map((a, i) => (
                            <div className="wz-card wz-card--row" key={a.id}>
                                <Field
                                    label="What"
                                    value={a.text}
                                    onChange={(v) =>
                                        set(
                                            'achievements',
                                            data.achievements.map((x, j) =>
                                                j === i ? { ...x, text: v } : x
                                            )
                                        )
                                    }
                                    placeholder="Secured AIR 450 in JEE Advanced"
                                    wide
                                />
                                <Field
                                    label="Year"
                                    value={a.year}
                                    onChange={(v) =>
                                        set(
                                            'achievements',
                                            data.achievements.map((x, j) =>
                                                j === i ? { ...x, year: v } : x
                                            )
                                        )
                                    }
                                    placeholder="2024"
                                />
                                <RemoveButton
                                    onClick={() =>
                                        set(
                                            'achievements',
                                            data.achievements.filter(
                                                (_, j) => j !== i
                                            )
                                        )
                                    }
                                />
                                <EntryAssist
                                    sectionKey="scholastic_achievements"
                                    kind="achievement"
                                    text={a.text}
                                    query={a.text}
                                    onImprove={() =>
                                        improveEntry(
                                            'achievements',
                                            'ac',
                                            'scholastic_achievements',
                                            a.id
                                        )
                                    }
                                    onApply={(t) =>
                                        set(
                                            'achievements',
                                            data.achievements.map((x, j) =>
                                                j === i ? { ...x, text: t } : x
                                            )
                                        )
                                    }
                                />
                            </div>
                        ))}
                        <button
                            type="button"
                            className="wz-btn"
                            onClick={() =>
                                set('achievements', [
                                    ...data.achievements,
                                    { id: uid(), text: '', year: '' },
                                ])
                            }
                        >
                            + Add an achievement
                        </button>
                    </>
                )
            case 'pors': {
                const upd = (i: number, patch: Partial<PorCard>) =>
                    set(
                        'pors',
                        data.pors.map((x, j) =>
                            j === i ? { ...x, ...patch } : x
                        )
                    )
                return (
                    <>
                        <h1>Clubs, teams and roles</h1>
                        <p className="wz-lead">
                            Council posts, club roles, event organising, TA
                            work. Showing leadership helps.
                        </p>
                        {data.pors.map((p, i) => (
                            <div className="wz-card" key={p.id}>
                                <div className="wz-card__head">
                                    <strong>Role {i + 1}</strong>
                                    <RemoveButton
                                        onClick={() =>
                                            set(
                                                'pors',
                                                data.pors.filter(
                                                    (_, j) => j !== i
                                                )
                                            )
                                        }
                                    />
                                </div>
                                <div className="wz-form">
                                    <Field
                                        label="Your role"
                                        value={p.role}
                                        onChange={(v) => upd(i, { role: v })}
                                        placeholder="Web Team Member"
                                    />
                                    <Field
                                        label="Club or body"
                                        value={p.org}
                                        onChange={(v) => upd(i, { org: v })}
                                        placeholder="DevCom"
                                    />
                                    <Field
                                        label="When"
                                        value={p.duration}
                                        onChange={(v) =>
                                            upd(i, { duration: v })
                                        }
                                        placeholder="Aug 2025 - Present"
                                        wide
                                    />
                                    <TextArea
                                        label="What did you do? One line per point"
                                        value={p.details}
                                        onChange={(v) => upd(i, { details: v })}
                                        placeholder={
                                            'Maintained the club website\nOrganised a workshop for 120 students'
                                        }
                                    />
                                </div>
                                <EntryAssist
                                    sectionKey="positions_of_responsibility"
                                    text={p.details}
                                    query={`${p.role} ${p.org} ${p.details}`}
                                    onImprove={() =>
                                        improveEntry(
                                            'pors',
                                            'po',
                                            'positions_of_responsibility',
                                            p.id
                                        )
                                    }
                                    onApply={(t) => upd(i, { details: t })}
                                />
                            </div>
                        ))}
                        <button
                            type="button"
                            className="wz-btn"
                            onClick={() =>
                                set('pors', [
                                    ...data.pors,
                                    {
                                        id: uid(),
                                        role: '',
                                        org: '',
                                        duration: '',
                                        details: '',
                                    },
                                ])
                            }
                        >
                            + Add a role
                        </button>
                    </>
                )
            }
            case 'experience': {
                const upd = (i: number, patch: Partial<ExpCard>) =>
                    set(
                        'experience',
                        data.experience.map((x, j) =>
                            j === i ? { ...x, ...patch } : x
                        )
                    )
                return (
                    <>
                        <div className="wz-section-head">
                            <h1>Internships and work</h1>
                            <CopyPromptButton
                                sectionKey="experience"
                                variant="wizard"
                            />
                        </div>
                        <p className="wz-lead">
                            Only if you have some. No experience yet is
                            completely fine, skip this.
                        </p>
                        {data.experience.map((e, i) => (
                            <div className="wz-card" key={e.id}>
                                <div className="wz-card__head">
                                    <strong>Experience {i + 1}</strong>
                                    <RemoveButton
                                        onClick={() =>
                                            set(
                                                'experience',
                                                data.experience.filter(
                                                    (_, j) => j !== i
                                                )
                                            )
                                        }
                                    />
                                </div>
                                <div className="wz-form">
                                    <Field
                                        label="Role"
                                        value={e.title}
                                        onChange={(v) => upd(i, { title: v })}
                                        placeholder="Software Intern"
                                    />
                                    <Field
                                        label="Company or lab"
                                        value={e.org}
                                        onChange={(v) => upd(i, { org: v })}
                                        placeholder="Company name"
                                    />
                                    <Field
                                        label="Location"
                                        value={e.location}
                                        onChange={(v) =>
                                            upd(i, { location: v })
                                        }
                                        placeholder="Bengaluru"
                                    />
                                    <Field
                                        label="When"
                                        value={e.timeline}
                                        onChange={(v) =>
                                            upd(i, { timeline: v })
                                        }
                                        placeholder="May 2025 - Jul 2025"
                                    />
                                    <TextArea
                                        label="What did you do? One line per point"
                                        value={e.details}
                                        onChange={(v) => upd(i, { details: v })}
                                    />
                                </div>
                                <EntryAssist
                                    sectionKey="professional_experience"
                                    text={e.details}
                                    query={`${e.title} ${e.org} ${e.details}`}
                                    onImprove={() =>
                                        improveEntry(
                                            'experience',
                                            'ex',
                                            'professional_experience',
                                            e.id
                                        )
                                    }
                                    onApply={(t) => upd(i, { details: t })}
                                />
                            </div>
                        ))}
                        <button
                            type="button"
                            className="wz-btn"
                            onClick={() =>
                                set('experience', [
                                    ...data.experience,
                                    {
                                        id: uid(),
                                        title: '',
                                        org: '',
                                        location: '',
                                        timeline: '',
                                        details: '',
                                    },
                                ])
                            }
                        >
                            + Add experience
                        </button>
                    </>
                )
            }
            case 'review':
                return (
                    <>
                        <h1>Your first draft is ready</h1>
                        <p className="wz-lead">{nextBestStep(data)}</p>
                        <div className="wz-card">
                            <strong>Pages</strong>
                            <div className="wz-row">
                                {[1, 2].map((n) => (
                                    <button
                                        key={n}
                                        type="button"
                                        className={`wz-btn${pages === n ? ' wz-btn--primary' : ''}`}
                                        onClick={() => void setPageCount(n)}
                                    >
                                        {n} page{n > 1 ? 's' : ''}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="wz-card">
                            <strong>Look</strong>
                            <p>
                                Your content works in every template. Try a few
                                and keep the one you like.
                            </p>
                            <button
                                type="button"
                                className="wz-btn"
                                onClick={() => setGallery(true)}
                            >
                                Browse templates
                            </button>
                        </div>
                        <div className="wz-card">
                            <strong>Optional: polish with AI</strong>
                            <p>
                                AI rewrites your project and role lines into
                                crisp resume bullets. It will not add facts.
                                Your own wording stays saved either way.
                            </p>
                            <button
                                type="button"
                                className="wz-btn"
                                disabled={polish !== null}
                                onClick={() => void polishAll()}
                            >
                                {polish ?? 'Polish my bullets'}
                            </button>
                        </div>
                    </>
                )
        }
    }, [current.key, data, mode, pasteText, pages, polish]) // eslint-disable-line react-hooks/exhaustive-deps

    const showPreview = step >= 3
    const isLast = step === STEPS.length - 1
    const canSkip = current.optional

    return (
        <div className="wz">
            <header className="wz-top">
                <button
                    type="button"
                    className="wz-link"
                    onClick={() => navigate('/home')}
                >
                    ← My resumes
                </button>
                <div
                    className="wz-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={STEPS.length}
                    aria-valuenow={step + 1}
                    aria-label="Progress"
                >
                    {STEPS.map((s, i) => (
                        <span
                            key={s.key}
                            className={i <= step ? 'on' : ''}
                            title={s.label}
                        />
                    ))}
                </div>
                <span className="wz-eta">
                    {current.label} · about {minutesLeft} min left · {percent}%
                    complete
                </span>
            </header>

            <div className={`wz-main${showPreview ? ' wz-main--split' : ''}`}>
                <section
                    className={`wz-pane${current.key === 'goal' || current.key === 'start' ? ' wz-pane--wide' : ''}`}
                >
                    {body}
                    {error && (
                        <p className="wz-error" role="alert">
                            {error}
                        </p>
                    )}
                    {busy && (
                        <p className="wz-busy" role="status">
                            {busy}
                        </p>
                    )}

                    {current.key !== 'goal' && current.key !== 'start' && (
                        <footer className="wz-foot">
                            <button
                                type="button"
                                className="wz-btn"
                                onClick={goBack}
                                disabled={busy !== null}
                            >
                                Back
                            </button>
                            <div className="wz-row">
                                {canSkip && !isLast && (
                                    <button
                                        type="button"
                                        className="wz-btn"
                                        onClick={() => setStep((n) => n + 1)}
                                        disabled={busy !== null}
                                    >
                                        Skip
                                    </button>
                                )}
                                {isLast ? (
                                    <button
                                        type="button"
                                        className="wz-btn wz-btn--primary"
                                        onClick={finish}
                                    >
                                        Open in editor
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        className="wz-btn wz-btn--primary"
                                        onClick={() => void goNext()}
                                        disabled={busy !== null}
                                    >
                                        Continue
                                    </button>
                                )}
                            </div>
                        </footer>
                    )}
                </section>

                {gallery && resumeId && (
                    <TemplateGallery
                        resumeId={resumeId}
                        currentKey=""
                        onClose={() => setGallery(false)}
                        onSwitched={() => void refreshPreview()}
                    />
                )}
                {showPreview && (
                    <aside className="wz-preview" aria-label="Live preview">
                        <div className="wz-preview__bar">
                            <span>Live preview</span>
                            <button
                                type="button"
                                className="wz-link"
                                onClick={() => void refreshPreview()}
                            >
                                Refresh
                            </button>
                        </div>
                        {previewUrl ? (
                            <iframe
                                title="Resume preview"
                                src={`${previewUrl}#toolbar=0&navpanes=0`}
                                className={
                                    previewState === 'loading' ? 'dim' : ''
                                }
                            />
                        ) : (
                            <div className="wz-preview__empty">
                                {previewState === 'error'
                                    ? 'Preview is unavailable right now. You can still continue.'
                                    : 'Your resume appears here as you go.'}
                            </div>
                        )}
                        {previewState === 'loading' && (
                            <div className="wz-preview__loading">Updating…</div>
                        )}
                    </aside>
                )}
            </div>
        </div>
    )
}

export default Wizard
