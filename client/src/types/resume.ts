export type GenerationStatus = 'pending' | 'generating' | 'done' | 'failed'

/**
 * Structured content for one entry. The shape is section-specific and is
 * validated server-side against the section type's JSON schema, so the client
 * treats it as opaque JSON rather than restating eight schemas.
 */
export type JsonValue =
    | string
    | number
    | boolean
    | null
    | JsonValue[]
    | { [key: string]: JsonValue }

export type EntryContent = JsonValue

export interface SectionEntry {
    id: string
    order: number
    rawInput: string
    content: EntryContent | null
    generationStatus: GenerationStatus
}

export interface SectionType {
    key: string
    displayName: string
    allowMultipleEntries: boolean
    entryHintText: string
}

export interface ResumeSection {
    id: string
    sectionType: SectionType
    order: number
    isVisible: boolean
    entries: SectionEntry[]
}

export interface VisualTheme {
    key: string
    displayName: string
    compatibleFamilies: string[]
}

export interface ResumeTemplate {
    key: string
    displayName: string
    family: string
    domain: string
    maxPages: number | null
    templateConfig: Record<string, JsonValue>
    availableThemes: VisualTheme[]
}

export interface Resume {
    id: string
    title: string
    template: { key: string; displayName: string }
    visualTheme: { key: string; displayName: string }
    pages: number
    configOverride: Record<string, JsonValue>
    isPinned: boolean
    sections: ResumeSection[]
    createdAt: string
    updatedAt: string
}

export interface ResumeListItem {
    id: string
    title: string
    template: { key: string; displayName: string }
    visualTheme: { key: string; displayName: string }
    isPinned: boolean
    createdAt: string
    updatedAt: string
}

/** Result of the GitHub connection check. */
export interface GithubStatus {
    /** The signed-in user has a GitHub account linked. */
    connected: boolean
    /** GitHub login of the linked account, when known. */
    login: string
    /** The server has GitHub OAuth credentials configured at all. */
    configured: boolean
}

/** A key-project entry extracted from a GitHub repository README. */
export interface ExtractedProject {
    title: string
    organization: string
    summary: string
    timeline: string
    bullets: string[]
    source_repo?: string
}
