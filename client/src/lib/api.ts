import axios from 'axios'
import type { Repo } from '../types/editor-panel/repos'
import type {
    FontOption,
    GetStyleResponse,
    PatchStyleResponse,
    Resume,
    ResumeListItem,
    ResumeSection,
    ResumeTemplate,
    SectionEntry,
    SwitchPlanResponse,
    SwitchTemplateSuccessResponse,
    TemplateSectionManifest,
    VisualTheme,
    RefitPreview,
    GenerationStatus,
    FittingReport,
} from '../types/resume'

// ============================================================================
// AXIOS BASE INSTANCE
// ============================================================================

export const APIInstance = axios.create({
    baseURL: import.meta.env?.VITE_API_HOST,
    timeout: 300000,
    withCredentials: false,
    headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
    },
})

// ============================================================================
// RESPONSE MAPPING HELPERS
// ============================================================================

// Raw (snake_case) shapes returned by the Django API.
interface RawKeyName {
    key: string
    display_name: string
    font_default?: string
    accent_default?: string
    line_spacing_default?: string
    word_spacing_default?: string
}

interface RawVisualTheme extends RawKeyName {
    compatible_families?: string[]
}

interface RawSectionEntry {
    id: string
    order: number
    raw_input: string
    content: unknown
    improvement_suggestion?: string
    improvement_example?: string
    example?: string
    generation_status: GenerationStatus
    content_origin?: 'unknown' | 'ai' | 'manual'
    fitting?: FittingReport
}

interface RawSectionType {
    key: string
    display_name: string
    allow_multiple_entries: boolean
    entry_hint_text: string
}

interface RawResumeSection {
    id: string
    section_type: RawSectionType
    order: number
    is_visible: boolean
    entries?: RawSectionEntry[]
}

interface RawTemplateSummary {
    key: string
    display_name: string
    font_default?: string
    accent_default?: string
    line_spacing_default?: string
    word_spacing_default?: string
}

interface RawVisualThemeSummary {
    key: string
    display_name: string
}

interface RawResume {
    id: string
    title: string
    template: RawTemplateSummary
    visual_theme: RawVisualThemeSummary
    pages: number
    profile_defaults?: Resume['profileDefaults']
    config_override?: Record<string, unknown>
    is_pinned: boolean
    sections?: RawResumeSection[]
    created_at: string
    updated_at: string
}

interface RawResumeListItem {
    id: string
    title: string
    template: { key: string; display_name: string }
    visual_theme: { key: string; display_name: string }
    is_pinned: boolean
    created_at: string
    updated_at: string
}

interface RawVisualTheme {
    key: string
    display_name: string
    compatible_families?: string[]
}

interface RawResumeTemplate extends RawKeyName {
    default_theme_key?: string
    fonts?: { key: string; label: string }[]
    accents?: string[]
    line_spacings?: string[]
    word_spacings?: string[]
    sections?: {
        key: string
        display_name: string
        is_default: boolean
        is_required: boolean
        default_order: number
    }[]
    family: string
    domain: string
    max_pages: number | null
    template_config?: Record<string, unknown>
    available_themes?: RawVisualTheme[]
}

function mapTheme(t: RawVisualTheme): VisualTheme {
    return {
        key: t.key,
        displayName: t.display_name,
        compatibleFamilies: t.compatible_families ?? [],
    }
}

function mapEntry(raw: RawSectionEntry): SectionEntry {
    return {
        id: raw.id,
        order: raw.order,
        rawInput: raw.raw_input,
        content: raw.content,
        generationStatus: raw.generation_status,
        improvementSuggestion: raw.improvement_suggestion,
        improvementExample: raw.improvement_example ?? raw.example,
        contentOrigin: raw.content_origin,
        fitting: raw.fitting,
    }
}

function mapSection(raw: RawResumeSection): ResumeSection {
    return {
        id: raw.id,
        sectionType: {
            key: raw.section_type.key,
            displayName: raw.section_type.display_name,
            allowMultipleEntries: raw.section_type.allow_multiple_entries,
            entryHintText: raw.section_type.entry_hint_text,
        },
        order: raw.order,
        isVisible: raw.is_visible,
        entries: (raw.entries ?? []).map(mapEntry),
    }
}

function mapResume(raw: RawResume): Resume {
    return {
        id: raw.id,
        title: raw.title,
        template: {
            key: raw.template.key,
            displayName: raw.template.display_name,
            fontDefault: raw.template.font_default,
            accentDefault: raw.template.accent_default,
            lineSpacingDefault: raw.template.line_spacing_default,
            wordSpacingDefault: raw.template.word_spacing_default,
        },
        visualTheme: {
            key: raw.visual_theme.key,
            displayName: raw.visual_theme.display_name,
        },
        pages: raw.pages,
        profileDefaults: raw.profile_defaults,
        configOverride: raw.config_override ?? {},
        isPinned: raw.is_pinned,
        sections: (raw.sections ?? []).map(mapSection),
        createdAt: raw.created_at,
        updatedAt: raw.updated_at,
    }
}

function mapListItem(raw: RawResumeListItem): ResumeListItem {
    return {
        id: raw.id,
        title: raw.title,
        template: {
            key: raw.template.key,
            displayName: raw.template.display_name,
        },
        visualTheme: {
            key: raw.visual_theme.key,
            displayName: raw.visual_theme.display_name,
        },
        isPinned: raw.is_pinned,
        createdAt: raw.created_at,
        updatedAt: raw.updated_at,
    }
}

function mapTemplate(raw: RawResumeTemplate): ResumeTemplate {
    return {
        key: raw.key,
        displayName: raw.display_name,
        family: raw.family,
        domain: raw.domain,
        maxPages: raw.max_pages,
        templateConfig: raw.template_config ?? {},
        availableThemes: (raw.available_themes ?? []).map(mapTheme),
        defaultThemeKey: raw.default_theme_key,
        fonts: (raw.fonts ?? []).map(
            (f): FontOption => ({
                key: f.key,
                label: f.label,
            })
        ),
        fontDefault: raw.font_default,
        accents: raw.accents ?? [],
        accentDefault: raw.accent_default,
        lineSpacings: raw.line_spacings ?? [],
        lineSpacingDefault: raw.line_spacing_default,
        wordSpacings: raw.word_spacings ?? [],
        wordSpacingDefault: raw.word_spacing_default,
        sections: (raw.sections ?? []).map(
            (s): TemplateSectionManifest => ({
                key: s.key,
                displayName: s.display_name,
                isDefault: s.is_default,
                isRequired: s.is_required,
                defaultOrder: s.default_order,
            })
        ),
    }
}

// ============================================================================
// TEMPLATES & THEMES
// ============================================================================

export async function listTemplates(): Promise<ResumeTemplate[]> {
    const res = await APIInstance.get('/api/resumes/templates/')
    return (res.data as RawResumeTemplate[]).map(mapTemplate)
}

export async function listThemes(family?: string): Promise<VisualTheme[]> {
    const params = family ? { family } : {}
    const res = await APIInstance.get('/api/resumes/themes/', { params })
    return res.data.map(
        (t: RawVisualTheme): VisualTheme => ({
            key: t.key,
            displayName: t.display_name,
            compatibleFamilies: t.compatible_families ?? [],
        })
    )
}

// ============================================================================
// RESUME CRUD
// ============================================================================

export async function listResumes(): Promise<{
    count: number
    results: ResumeListItem[]
}> {
    const res = await APIInstance.get('/api/resumes/')
    return {
        count: res.data.count ?? 0,
        results: (res.data.results ?? []).map(mapListItem),
    }
}

export async function getResume(id: string): Promise<Resume> {
    const res = await APIInstance.get(`/api/resumes/${id}/`)
    return mapResume(res.data)
}

export interface CreateResumePayload {
    title: string
    templateKey: string
    visualThemeKey: string
    pages?: number
    configOverride?: Record<string, unknown>
    importContent?: string
}

export async function createResume(
    payload: CreateResumePayload
): Promise<Resume> {
    const res = await APIInstance.post('/api/resumes/', {
        title: payload.title,
        template_key: payload.templateKey,
        visual_theme_key: payload.visualThemeKey,
        pages: payload.pages ?? 1,
        config_override: payload.configOverride ?? {},
        import_content: payload.importContent || undefined,
    })
    return mapResume(res.data)
}

export interface PatchResumePayload {
    title?: string
    visualThemeKey?: string
    pages?: number
    configOverride?: Record<string, unknown>
    isPinned?: boolean
}

export async function patchResume(
    id: string,
    payload: PatchResumePayload
): Promise<Resume> {
    const body: Record<string, unknown> = {}
    if (payload.title !== undefined) body.title = payload.title
    if (payload.visualThemeKey !== undefined)
        body.visual_theme_key = payload.visualThemeKey
    if (payload.pages !== undefined) body.pages = payload.pages
    if (payload.configOverride !== undefined)
        body.config_override = payload.configOverride
    if (payload.isPinned !== undefined) body.is_pinned = payload.isPinned
    const res = await APIInstance.patch(`/api/resumes/${id}/`, body)
    return mapResume(res.data)
}

export async function deleteResume(id: string): Promise<void> {
    await APIInstance.delete(`/api/resumes/${id}/`)
}

export async function duplicateResume(id: string): Promise<Resume> {
    const res = await APIInstance.post(`/api/resumes/${id}/duplicate/`)
    return mapResume(res.data)
}

// ============================================================================
// SECTIONS
// ============================================================================

export async function addSection(
    resumeId: string,
    sectionTypeKey: string
): Promise<ResumeSection> {
    const res = await APIInstance.post(`/api/resumes/${resumeId}/sections/`, {
        section_type_key: sectionTypeKey,
    })
    return mapSection(res.data)
}

export async function updateSection(
    resumeId: string,
    sectionId: string,
    payload: { order?: number; isVisible?: boolean }
): Promise<ResumeSection> {
    const body: Record<string, unknown> = {}
    if (payload.order !== undefined) body.order = payload.order
    if (payload.isVisible !== undefined) body.is_visible = payload.isVisible
    const res = await APIInstance.patch(
        `/api/resumes/${resumeId}/sections/${sectionId}/`,
        body
    )
    return mapSection(res.data)
}

export async function deleteSection(
    resumeId: string,
    sectionId: string
): Promise<void> {
    await APIInstance.delete(`/api/resumes/${resumeId}/sections/${sectionId}/`)
}

// ============================================================================
// ENTRIES
// ============================================================================

export async function addEntry(
    resumeId: string,
    sectionId: string,
    rawInput = '',
    content?: unknown
): Promise<SectionEntry> {
    const body: Record<string, unknown> = { raw_input: rawInput }
    // Supplying content up front marks the entry as generated, so it renders
    // straight away instead of sitting in "pending".
    if (content !== undefined) body.content = content
    const res = await APIInstance.post(
        `/api/resumes/${resumeId}/sections/${sectionId}/entries/`,
        body
    )
    return mapEntry(res.data)
}

/** Text from an uploaded PDF, DOCX or text resume. No AI involved. */
export async function extractResumeText(file: File): Promise<string> {
    const form = new FormData()
    form.append('file', file)
    // The instance defaults to JSON, which makes axios flatten FormData and drop the file.
    const res = await APIInstance.post('/api/resumes/import/extract/', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
    })
    return res.data.text as string
}

export async function getEntry(
    resumeId: string,
    sectionId: string,
    entryId: string
): Promise<SectionEntry> {
    const response = await APIInstance.get(
        `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/`,
        { timeout: 5000 }
    )
    return mapEntry(response.data)
}

export async function updateEntry(
    resumeId: string,
    sectionId: string,
    entryId: string,
    payload: { rawInput?: string; content?: unknown; order?: number }
): Promise<SectionEntry> {
    const body: Record<string, unknown> = {}
    if (payload.rawInput !== undefined) body.raw_input = payload.rawInput
    if (payload.content !== undefined) body.content = payload.content
    if (payload.order !== undefined) body.order = payload.order
    const res = await APIInstance.patch(
        `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/`,
        body
    )
    return mapEntry(res.data)
}

export async function deleteEntry(
    resumeId: string,
    sectionId: string,
    entryId: string
): Promise<void> {
    await APIInstance.delete(
        `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/`
    )
}

// ============================================================================
// GENERATION & RENDERING
// ============================================================================

export interface LLMGenerationErrorPayload {
    status: number
    error: string
    limitType?: '30_minute' | 'daily'
    message: string
    retryAfter?: number
    resetAt?: string
    blockedUntil?: string
    details?: string
}

export class LLMGenerationError extends Error {
    payload: LLMGenerationErrorPayload
    constructor(payload: LLMGenerationErrorPayload) {
        super(payload.message || 'LLM generation failed')
        this.name = 'LLMGenerationError'
        this.payload = payload
    }
}

/** Up to 3 questions about facts the notes leave out. Empty means just generate. */
export async function getFollowups(
    resumeId: string,
    sectionId: string,
    entryId: string,
    rawInput: string
): Promise<string[]> {
    try {
        const res = await APIInstance.post(
            `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/followups/`,
            { raw_input: rawInput }
        )
        return Array.isArray(res.data?.questions) ? res.data.questions : []
    } catch {
        return []
    }
}

/** Up to 3 alternative wordings of one bullet. Throws LLMGenerationError when rate-limited. */
export async function rewriteBullet(
    resumeId: string,
    sectionId: string,
    entryId: string,
    bullet: string
): Promise<string[]> {
    try {
        const res = await APIInstance.post(
            `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/rewrite/`,
            { bullet }
        )
        return Array.isArray(res.data?.variants) ? res.data.variants : []
    } catch (err: unknown) {
        if (axios.isAxiosError(err) && err.response) {
            const data = (err.response.data as Record<string, unknown>) || {}
            throw new LLMGenerationError({
                status: err.response.status,
                error: (data.error as string) || 'unknown_error',
                limitType: data.limit_type as '30_minute' | 'daily' | undefined,
                message: (data.message as string) || err.message,
                retryAfter: data.retry_after as number | undefined,
            })
        }
        throw err
    }
}

const toGenerationError = (
    status: number,
    data: Record<string, unknown>,
    fallback: string
) =>
    new LLMGenerationError({
        status,
        error: (data.error as string) || 'unknown_error',
        limitType: data.limit_type as '30_minute' | 'daily' | undefined,
        message: (data.message as string) || fallback,
        retryAfter: data.retry_after as number | undefined,
        resetAt: data.reset_at as string | undefined,
        blockedUntil: data.blocked_until as string | undefined,
        details: data.details as string | undefined,
    })

/** Starts generation as a background job and polls it, so no request is held open for the whole model call. */
export async function generateEntry(
    resumeId: string,
    sectionId: string,
    entryId: string,
    fitToLine = true
): Promise<SectionEntry> {
    try {
        const start = await APIInstance.post(
            `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/generate/`,
            { fit_to_line: fitToLine },
            { params: { async: 1 } }
        )
        if (start.status !== 202) return mapEntry(start.data)

        const jobId = start.data.id as string
        const deadline = Date.now() + 150_000
        while (Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 1000))
            const job = (await APIInstance.get(`/api/resumes/jobs/${jobId}/`))
                .data
            if (job.status !== 'done') continue
            if (job.http_status === 200) return mapEntry(job.data)
            throw toGenerationError(
                job.http_status ?? 500,
                job.data ?? {},
                'LLM generation failed'
            )
        }
        throw new LLMGenerationError({
            status: 504,
            error: 'timeout',
            message:
                'This is taking longer than usual. Your text is saved; try again in a minute.',
        })
    } catch (err: unknown) {
        if (err instanceof LLMGenerationError) throw err
        if (axios.isAxiosError(err) && err.response) {
            throw toGenerationError(
                err.response.status,
                (err.response.data as Record<string, unknown>) || {},
                err.message
            )
        }
        throw err
    }
}

export async function previewRefit(
    resumeId: string,
    includeManual: boolean
): Promise<RefitPreview> {
    const res = await APIInstance.post<RefitPreview>(
        `/api/resumes/${resumeId}/refit/preview/`,
        { include_manual: includeManual }
    )
    return res.data
}

export async function applyRefit(
    resumeId: string,
    token: string,
    selectedIds: string[]
): Promise<{ pdf?: string; latex?: string }> {
    const res = await APIInstance.post<{ pdf?: string; latex?: string }>(
        `/api/resumes/${resumeId}/refit/apply/`,
        { token, selected_ids: selectedIds }
    )
    return res.data
}

export function base64ToPdfBlobUrl(pdfBase64: string): string {
    const binaryString = atob(pdfBase64)
    const byteArray = new Uint8Array(binaryString.length)
    for (let i = 0; i < binaryString.length; i++) {
        byteArray[i] = binaryString.charCodeAt(i)
    }
    const pdfBlob = new Blob([byteArray], { type: 'application/pdf' })
    return URL.createObjectURL(pdfBlob)
}

export async function getStyle(resumeId: string): Promise<GetStyleResponse> {
    const res = await APIInstance.get(`/api/resumes/${resumeId}/style/`)
    const styleData = res.data.style || {}
    return {
        style: {
            font: styleData.font,
            accent: styleData.accent,
            lineSpacing: styleData.line_spacing ?? '1.00',
            wordSpacing: styleData.word_spacing ?? '1.00',
            line_spacing: styleData.line_spacing,
            word_spacing: styleData.word_spacing,
        },
        options: {
            fonts: (res.data.options?.fonts ?? []).map(
                (f: { key: string; label: string }) => ({
                    key: f.key,
                    label: f.label,
                })
            ),
            fontDefault: res.data.options?.font_default ?? 'lmodern',
            accents: res.data.options?.accents ?? [],
            accentDefault: res.data.options?.accent_default ?? '#4B41C8',
            lineSpacings: res.data.options?.line_spacings ?? [],
            lineSpacingDefault:
                res.data.options?.line_spacing_default ?? '1.00',
            wordSpacings: res.data.options?.word_spacings ?? [],
            wordSpacingDefault:
                res.data.options?.word_spacing_default ?? '1.00',
        },
    }
}

export async function patchStyle(
    resumeId: string,
    patch: {
        font?: string
        accent?: string
        lineSpacing?: string
        wordSpacing?: string
        line_spacing?: string
        word_spacing?: string
    },
    signal?: AbortSignal
): Promise<PatchStyleResponse> {
    const body: Record<string, unknown> = {}
    if (patch.font !== undefined) body.font = patch.font
    if (patch.accent !== undefined) body.accent = patch.accent
    if (patch.lineSpacing !== undefined) body.line_spacing = patch.lineSpacing
    else if (patch.line_spacing !== undefined)
        body.line_spacing = patch.line_spacing
    if (patch.wordSpacing !== undefined) body.word_spacing = patch.wordSpacing
    else if (patch.word_spacing !== undefined)
        body.word_spacing = patch.word_spacing

    const res = await APIInstance.patch(
        `/api/resumes/${resumeId}/style/`,
        body,
        { signal }
    )
    const data = res.data
    return {
        changed: data.changed,
        style: {
            font: data.style?.font,
            accent: data.style?.accent,
            lineSpacing: data.style?.line_spacing ?? '1.00',
            wordSpacing: data.style?.word_spacing ?? '1.00',
            line_spacing: data.style?.line_spacing,
            word_spacing: data.style?.word_spacing,
        },
        pdf: data.pdf,
        latex: data.latex,
        pages: data.pages ?? data.page_count,
        pageCount: data.page_count ?? data.pages,
    }
}

export async function switchTemplate(
    resumeId: string,
    payload: { templateKey: string; themeKey?: string; dryRun?: boolean },
    signal?: AbortSignal
): Promise<SwitchPlanResponse | SwitchTemplateSuccessResponse> {
    const body: Record<string, unknown> = {
        template_key: payload.templateKey,
        dry_run: Boolean(payload.dryRun),
    }
    if (payload.themeKey) {
        body.theme_key = payload.themeKey
    }
    const res = await APIInstance.post(
        `/api/resumes/${resumeId}/template/`,
        body,
        { signal }
    )
    const data = res.data
    if (data.dry_run) {
        return {
            dryRun: true,
            plan: {
                willHide: data.plan?.will_hide ?? [],
                willAddEmpty: data.plan?.will_add_empty ?? [],
                willRestore: data.plan?.will_restore ?? [],
                styleReset: data.plan?.style_reset ?? [],
                unchanged: data.plan?.unchanged ?? [],
            },
        }
    }

    return {
        changed: data.changed,
        template: {
            key: data.template?.key,
            displayName: data.template?.display_name,
        },
        themeKey: data.theme_key,
        sections: (data.sections ?? []).map(
            (s: {
                key: string
                display_name: string
                order: number
                is_visible: boolean
                has_data: boolean
            }) => ({
                key: s.key,
                displayName: s.display_name,
                order: s.order,
                isVisible: s.is_visible,
                hasData: s.has_data,
            })
        ),
        style: {
            font: data.style?.font,
            accent: data.style?.accent,
            lineSpacing: data.style?.line_spacing ?? '1.00',
            wordSpacing: data.style?.word_spacing ?? '1.00',
            line_spacing: data.style?.line_spacing,
            word_spacing: data.style?.word_spacing,
        },
        options: {
            fonts: (data.options?.fonts ?? []).map(
                (f: { key: string; label: string }) => ({
                    key: f.key,
                    label: f.label,
                })
            ),
            fontDefault: data.options?.font_default ?? 'lmodern',
            accents: data.options?.accents ?? [],
            accentDefault: data.options?.accent_default ?? '#4B41C8',
            lineSpacings: data.options?.line_spacings ?? [],
            lineSpacingDefault: data.options?.line_spacing_default ?? '1.00',
            wordSpacings: data.options?.word_spacings ?? [],
            wordSpacingDefault: data.options?.word_spacing_default ?? '1.00',
        },
        warnings: data.warnings ?? [],
        pdf: data.pdf,
        latex: data.latex,
        pages: data.pages ?? data.page_count,
        pageCount: data.page_count ?? data.pages,
    }
}

export interface RenderedResumeResponse {
    pdfUrl: string
    latexCode: string
}

export async function renderResume(
    resumeId: string
): Promise<RenderedResumeResponse> {
    const res = await APIInstance.post(`/api/resumes/${resumeId}/render/`)

    const pdfBase64 = res.data?.pdf
    const latexCode = res.data?.latex

    if (typeof pdfBase64 !== 'string')
        throw new Error('PDF payload missing or invalid')
    if (typeof latexCode !== 'string')
        throw new Error('LaTeX payload missing or invalid')

    const pdfUrl = base64ToPdfBlobUrl(pdfBase64)
    return { pdfUrl, latexCode }
}

export async function getGithubAuthorizationUrl(
    redirectTo: string
): Promise<string> {
    const res = await APIInstance.get('/api/resume-renderer/github/connect/', {
        params: {
            redirect_to: redirectTo,
        },
    })

    return res.data.authorization_url
}

export async function getGithubStatus(): Promise<{ configured: boolean; connected: boolean }> {
    const res = await APIInstance.get(
        '/api/resume-renderer/github/status/'
    )

    return res.data
}

export async function getGithubRepositories(): Promise<Repo[]> {
    const res = await APIInstance.get(
        '/api/resume-renderer/github/repositories/'
    )

    return res.data.data
}

export async function importGithubProjects(repositories: Repo[]) {
    const res = await APIInstance.post(
        '/api/resume-renderer/github/import-projects/',
        {
            repositories: repositories.map((repo) => ({
                name: repo.name,
                owner: repo.owner,
                description: repo.description,
                language: repo.language,
                stargazers_count: repo.stars,
            })),
        }
    )
    return res.data?.data ?? []
}

// ============================================================================
// STATUS EVENTS (autosave indicator, AI quota refresh)
// ============================================================================

const emit = (name: string) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(name))
}

const isSave = (method?: string, url?: string) =>
    !!method &&
    ['patch', 'delete', 'post'].includes(method.toLowerCase()) &&
    !!url &&
    /\/(entries|sections)\//.test(url) &&
    !/\/(generate|followups|rewrite)\/$/.test(url)

APIInstance.interceptors.request.use((cfg) => {
    if (isSave(cfg.method, cfg.url)) emit('orbit:saving')
    return cfg
})
APIInstance.interceptors.response.use(
    (res) => {
        if (isSave(res.config.method, res.config.url)) emit('orbit:saved')
        if (/\/(generate|followups|rewrite)\/$/.test(res.config.url ?? ''))
            emit('orbit:ai-used')
        return res
    },
    (err) => {
        if (isSave(err.config?.method, err.config?.url))
            emit('orbit:save-failed')
        return Promise.reject(err)
    }
)

// ============================================================================
// AI QUOTA, VERSION HISTORY, SHARING
// ============================================================================

export interface AiWindow {
    left: number
    limit: number
    resetsIn: number
}
export interface AiUsage {
    short: AiWindow
    daily: AiWindow
}

const mapWindow = (w: {
    left: number
    limit: number
    resets_in: number
}): AiWindow => ({
    left: w.left,
    limit: w.limit,
    resetsIn: w.resets_in,
})

export async function getAiUsage(): Promise<AiUsage> {
    const res = await APIInstance.get('/api/resumes/ai-usage/')
    return {
        short: mapWindow(res.data.short),
        daily: mapWindow(res.data.daily),
    }
}

export interface VersionSummary {
    id: string
    createdAt: string
    title: string
    entries: number
    sections: number
}
const mapVersion = (v: {
    id: string
    created_at: string
    title: string
    entries: number
    sections: number
}): VersionSummary => ({
    id: v.id,
    createdAt: v.created_at,
    title: v.title,
    entries: v.entries,
    sections: v.sections,
})

export async function listVersions(
    resumeId: string
): Promise<VersionSummary[]> {
    const res = await APIInstance.get(`/api/resumes/${resumeId}/versions/`)
    return res.data.results.map(mapVersion)
}
export async function createCheckpoint(
    resumeId: string
): Promise<VersionSummary> {
    const res = await APIInstance.post(`/api/resumes/${resumeId}/versions/`)
    return mapVersion(res.data)
}
export async function restoreVersion(
    resumeId: string,
    versionId: string
): Promise<Resume> {
    const res = await APIInstance.post(
        `/api/resumes/${resumeId}/versions/${versionId}/restore/`
    )
    return mapResume(res.data)
}

export interface ReviewComment {
    id: string
    authorName: string
    sectionKey: string
    text: string
    resolved: boolean
    createdAt: string
}
const mapComment = (c: {
    id: string
    author_name: string
    section_key: string
    text: string
    resolved: boolean
    created_at: string
}): ReviewComment => ({
    id: c.id,
    authorName: c.author_name,
    sectionKey: c.section_key,
    text: c.text,
    resolved: c.resolved,
    createdAt: c.created_at,
})

export interface ShareLinkInfo {
    token: string
    allowComments: boolean
    expiresAt: string | null
    live: boolean
}
const mapLink = (l: {
    token: string
    allow_comments: boolean
    expires_at: string | null
    live: boolean
}): ShareLinkInfo => ({
    token: l.token,
    allowComments: l.allow_comments,
    expiresAt: l.expires_at,
    live: l.live,
})

export async function getShare(
    resumeId: string
): Promise<{ link: ShareLinkInfo | null; comments: ReviewComment[] }> {
    const res = await APIInstance.get(`/api/resumes/${resumeId}/share/`)
    return {
        link: res.data.link ? mapLink(res.data.link) : null,
        comments: res.data.comments.map(mapComment),
    }
}
export async function saveShare(
    resumeId: string,
    opts: { expiresInDays: number | null; allowComments: boolean }
): Promise<ShareLinkInfo> {
    const res = await APIInstance.post(`/api/resumes/${resumeId}/share/`, {
        expires_in_days: opts.expiresInDays,
        allow_comments: opts.allowComments,
    })
    return mapLink(res.data)
}
export async function revokeShare(resumeId: string): Promise<void> {
    await APIInstance.delete(`/api/resumes/${resumeId}/share/`)
}
export async function resolveComment(
    resumeId: string,
    commentId: string,
    resolved: boolean
): Promise<ReviewComment> {
    const res = await APIInstance.patch(
        `/api/resumes/${resumeId}/comments/${commentId}/`,
        { resolved }
    )
    return mapComment(res.data)
}

/** Public: used by the review page. No sign-in. */
export async function getShared(token: string): Promise<{
    title: string
    pdfUrl: string
    allowComments: boolean
    comments: ReviewComment[]
}> {
    const res = await APIInstance.get(`/api/shared/${token}/`, {
        headers: { Authorization: undefined },
    })
    return {
        title: res.data.title,
        pdfUrl: base64ToPdfBlobUrl(res.data.pdf),
        allowComments: res.data.allow_comments,
        comments: res.data.comments.map(mapComment),
    }
}
export async function postSharedComment(
    token: string,
    name: string,
    text: string
): Promise<ReviewComment> {
    const res = await APIInstance.post(
        `/api/shared/${token}/comments/`,
        { name, text },
        { headers: { Authorization: undefined } }
    )
    return mapComment(res.data)
}

export interface ExampleSnippet {
    id: string
    title: string
    text: string
    department: string
    domain: string
    seasonYear: string
    isSample: boolean
    /** Signed link to the senior's original PDF; empty for sample snippets. */
    sourceUrl: string
}

const mapExamples = (data: {
    results: Array<Record<string, unknown>>
}): ExampleSnippet[] =>
    data.results.map((r) => ({
        id: r.id as string,
        title: r.title as string,
        text: r.text as string,
        department: r.department as string,
        domain: r.domain as string,
        seasonYear: r.season_year as string,
        isSample: Boolean(r.is_sample),
        sourceUrl: (r.source_url as string) || '',
    }))

/** Anonymised snippets from seniors' resumes that resemble the student's notes. */
export async function getExamples(
    resumeId: string,
    sectionId: string,
    entryId: string,
    query: string
): Promise<ExampleSnippet[]> {
    const res = await APIInstance.get(
        `/api/resumes/${resumeId}/sections/${sectionId}/entries/${entryId}/examples/`,
        { params: { q: query } }
    )
    return mapExamples(res.data)
}

/** Same, by section key, for the wizard (works before an entry is saved). */
export async function getSectionExamples(
    sectionKey: string,
    query: string,
    department = ''
): Promise<ExampleSnippet[]> {
    const res = await APIInstance.get('/api/resumes/examples/', {
        params: { section: sectionKey, q: query, department },
    })
    return mapExamples(res.data)
}
