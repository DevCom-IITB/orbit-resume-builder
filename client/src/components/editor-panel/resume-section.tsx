import { useEffect, useState } from 'react'
import SectionItem from './section-item'
import type {
    LocalSection,
    LocalEntry,
} from '../../types/editor-panel/local-state'
import { toLocalEntry } from '../../types/editor-panel/local-state'
import type { Resume, SectionEntry } from '../../types/resume'
import {
    addEntry,
    deleteEntry,
    updateEntry,
    getGithubAuthorizationUrl,
    getGithubStatus,
    getGithubRepositories,
    importGithubProjects,
} from '../../lib/api'
import { DndContext, type DragEndEvent } from '@dnd-kit/core'
import {
    SortableContext,
    verticalListSortingStrategy,
    arrayMove,
    useSortable,
} from '@dnd-kit/sortable'
import { ChevronDown, ChevronUp, Pencil, GripHorizontal } from 'lucide-react'
import ProjectModal from './modals/ProjectModal'
import GithubModal from './modals/GithubModal'
import type { Project, Repo } from '../../types/editor-panel/repos'
import GithubAuthModal from './modals/GithubAuthModal'

interface ResumeSectionProps {
    section: LocalSection
    isSectionReorderEnabled: boolean
    resumeId: string
    profileDefaults?: Resume['profileDefaults']
    itemLabel: string
    onSectionCollapse: (sectionId: string) => void
    onEntriesChanged: (sectionId: string, entries: LocalEntry[]) => void
    onEntryExpanded: (sectionId: string, entryId: string) => void
    onEntryUpdated: (sectionId: string, entry: SectionEntry) => void
    onRenderRequest: () => void
    onImportRepos: (sectionKey: string, importedRepos: Project[]) => void
}

const ResumeSection = ({
    section,
    isSectionReorderEnabled,
    resumeId,
    profileDefaults,
    itemLabel,
    onSectionCollapse,
    onEntriesChanged,
    onEntryExpanded,
    onEntryUpdated,
    onRenderRequest,
    onImportRepos,
}: ResumeSectionProps) => {
    const [isReorderEnabled, setReorderEnabled] = useState(false)
    const [showProjectModal, setShowProjectModal] = useState(false)
    const [showGithubModal, setShowGithubModal] = useState(false)
    const [githubError, setGithubError] = useState<string | null>(null)
    const [githubRepos, setGithubRepos] = useState<Repo[]>([])
    const [showGithubAuthModal, setShowGithubAuthModal] = useState(false)
    const [githubAuthStatus, setGithubAuthStatus] = useState<
        'auth' | 'fetch' | 'error' | 'idle'
    >('auth')
    const [isImportingProjects, setIsImportingProjects] = useState(false)

    useEffect(() => {
        if (section.entries.length <= 1) setReorderEnabled(false)
    }, [section.entries.length])

    const { attributes, listeners, setNodeRef, transform, transition } =
        useSortable({
            id: `section-${section.id}`,
            disabled: !isSectionReorderEnabled,
        })

    const handleEntryAdd = async () => {
        try {
            const newEntry = await addEntry(resumeId, section.id)
            const localEntry: LocalEntry = {
                ...toLocalEntry(newEntry),
                isCollapsed: false,
            }
            onEntryExpanded(section.id, localEntry.id)
            onEntriesChanged(section.id, [...section.entries, localEntry])
        } catch (err) {
            console.error('[ResumeSection] addEntry failed:', err)
        }
    }

    const handleEntryDelete = (entryId: string) => {
        deleteEntry(resumeId, section.id, entryId)
            .then(() => {
                onEntriesChanged(
                    section.id,
                    section.entries.filter((e) => e.id !== entryId)
                )
            })
            .catch((err) =>
                console.error('[ResumeSection] deleteEntry failed:', err)
            )
    }

    const handleEntryCollapseToggle = (entryId: string) => {
        const entry = section.entries.find((item) => item.id === entryId)
        if (entry?.isCollapsed) onEntryExpanded(section.id, entryId)
        onEntriesChanged(
            section.id,
            section.entries.map((e) =>
                e.id === entryId ? { ...e, isCollapsed: !e.isCollapsed } : e
            )
        )
    }

    const handleCollapseAll = () => {
        onEntriesChanged(
            section.id,
            section.entries.map((e) => ({ ...e, isCollapsed: true }))
        )
    }

    const handleDragEnd = (event: DragEndEvent) => {
        window.LAST_DND_TIME = Date.now()
        const { active, over } = event
        if (!over || active.id === over.id) return

        const oldIndex = section.entries.findIndex((e) => e.id === active.id)
        const newIndex = section.entries.findIndex((e) => e.id === over.id)
        const reordered = arrayMove(section.entries, oldIndex, newIndex)

        onEntriesChanged(section.id, reordered)

        // Persist new order to server (optimistic — fire and forget)
        reordered.forEach((entry, idx) => {
            updateEntry(resumeId, section.id, entry.id, { order: idx }).catch(
                console.error
            )
        })
    }

    const loadRepositories = async () => {
        const repos = await getGithubRepositories()
        setGithubRepos(repos.map((repo) => ({ ...repo, selected: false })))
    }

    const showAuthError = (message: string) => {
        setGithubError(message)
        setGithubAuthStatus('error')
        window.setTimeout(() => {
            setShowGithubAuthModal(false)
            setGithubAuthStatus('idle')
        }, 2500)
    }

    const handleGithubImport = async () => {
        setShowProjectModal(false)
        setGithubError(null)

        let status
        try {
            status = await getGithubStatus()
        } catch (error) {
            console.error('[ResumeSection] GitHub status check failed:', error)
            setShowGithubAuthModal(true)
            showAuthError('Could not reach the server. Please try again.')
            return
        }

        if (!status.configured) {
            setShowGithubAuthModal(true)
            showAuthError(
                'GitHub import is not configured on this server. Ask an admin to set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.'
            )
            return
        }

        if (status.connected) {
            setGithubAuthStatus('fetch')
            setShowGithubAuthModal(true)
            try {
                await loadRepositories()
            } catch (error) {
                console.error(
                    '[ResumeSection] Failed to list repositories:',
                    error
                )
                showAuthError('Could not load your repositories.')
                return
            }
            setShowGithubAuthModal(false)
            setGithubAuthStatus('idle')
            setShowGithubModal(true)
            return
        }

        // Not connected yet — run the OAuth popup.
        let authorizationUrl: string
        try {
            const redirectTo = window.location.pathname + window.location.search
            authorizationUrl = await getGithubAuthorizationUrl(redirectTo)
        } catch (error) {
            console.error(
                '[ResumeSection] Failed to start GitHub OAuth:',
                error
            )
            setShowGithubAuthModal(true)
            showAuthError('Could not start GitHub sign-in.')
            return
        }

        const popup = window.open(
            authorizationUrl,
            'github-oauth',
            'popup,width=700,height=800,left=300,top=100'
        )

        setGithubAuthStatus('auth')
        setShowGithubAuthModal(true)

        if (!popup) {
            showAuthError(
                'The GitHub popup was blocked. Allow popups and retry.'
            )
            return
        }

        const finish = async () => {
            let connected = false
            try {
                connected = (await getGithubStatus()).connected
            } catch (error) {
                console.error(
                    '[ResumeSection] GitHub status check failed:',
                    error
                )
            }

            if (!connected) {
                showAuthError('GitHub authentication was cancelled or failed.')
                return
            }

            setGithubAuthStatus('fetch')
            try {
                await loadRepositories()
            } catch (error) {
                console.error(
                    '[ResumeSection] Failed to list repositories:',
                    error
                )
                showAuthError(
                    'Connected, but your repositories could not be loaded.'
                )
                return
            }

            setShowGithubAuthModal(false)
            setGithubAuthStatus('idle')
            setShowGithubModal(true)
        }

        // The callback page posts a message when it closes; polling for a
        // closed popup is the fallback for when the user dismisses it.
        let settled = false
        const settle = () => {
            if (settled) return
            settled = true
            window.clearInterval(timer)
            window.removeEventListener('message', onMessage)
            void finish()
        }

        const onMessage = (event: MessageEvent) => {
            if (event.source !== popup) return
            const type = (event.data as { type?: string } | null)?.type
            if (
                type === 'GITHUB_AUTH_SUCCESS' ||
                type === 'GITHUB_AUTH_ERROR'
            ) {
                settle()
            }
        }
        window.addEventListener('message', onMessage)

        const timer = window.setInterval(() => {
            if (popup.closed) settle()
        }, 500)
    }

    const handleClearAllImports = () => {
        setGithubRepos(
            githubRepos.map((repo) => {
                return {
                    ...repo,
                    selected: false,
                }
            })
        )
    }

    const handleImportedRepoMap = async () => {
        setIsImportingProjects(true)

        const selectedRepos = githubRepos.filter((repo) => repo.selected)

        const importedProjects = await importGithubProjects(selectedRepos)

        setIsImportingProjects(false)
        setShowGithubModal(false)

        onImportRepos('key_projects', importedProjects)
    }

    const handleAuthModalClose = (status: string) => {
        if (status === 'cancel') {
            setShowGithubAuthModal(false)
        } else if (status === 'authenticated') {
            setShowGithubAuthModal(false)
            setShowGithubModal(true)
        }
    }

    return (
        <div
            className="resume-section-card"
            ref={setNodeRef}
            style={{
                transform: transform
                    ? `translate3d(0px, ${transform.y}px, 0px)`
                    : undefined,
                transition,
            }}
        >
            <div className="resume-section-topbar">
                {isSectionReorderEnabled && (
                    <div
                        className="section-drag-container"
                        style={{
                            visibility: isSectionReorderEnabled
                                ? 'visible'
                                : 'hidden',
                            pointerEvents: isSectionReorderEnabled
                                ? 'auto'
                                : 'none',
                        }}
                    >
                        <button
                            className="section-drag-button"
                            {...attributes}
                            {...listeners}
                        >
                            <GripHorizontal className="lucide-icon drag-icon" />
                        </button>
                    </div>
                )}

                <h1
                    className={`resume-section-title ${section.isCollapsed ? 'collapsed' : 'expanded'}`}
                >
                    {section.sectionType.displayName}
                </h1>

                <div
                    className="resume-section-topbar-controls"
                    style={{ minWidth: '11rem' }}
                >
                    {section.entries.length > 1 && (
                        <div
                            className="section-item-toolbar"
                            style={{
                                display: isSectionReorderEnabled
                                    ? 'none'
                                    : section.isCollapsed
                                      ? 'none'
                                      : 'flex',
                            }}
                        >
                            <button
                                className={`item-reorder-toggle-button ${isReorderEnabled ? 'save' : 'edit'}`}
                                onClick={() => {
                                    if (!isReorderEnabled) handleCollapseAll()
                                    setReorderEnabled((prev) => !prev)
                                }}
                            >
                                <>
                                    {!isReorderEnabled && (
                                        <Pencil className="lucide-button-icon" />
                                    )}
                                    <span>
                                        {isReorderEnabled ? 'Save' : 'Reorder'}{' '}
                                    </span>
                                </>
                            </button>
                        </div>
                    )}

                    <div
                        className="section-collapse-container"
                        style={{
                            display: isSectionReorderEnabled ? 'none' : 'flex',
                        }}
                    >
                        <button
                            className="section-collapse-button"
                            onClick={() => {
                                const lastDrag = window.LAST_DND_TIME ?? 0
                                if (Date.now() - lastDrag < 180) return
                                onSectionCollapse(section.id)
                            }}
                            aria-label={
                                section.isCollapsed
                                    ? `Expand ${section.sectionType.displayName}`
                                    : `Collapse ${section.sectionType.displayName}`
                            }
                            aria-expanded={!section.isCollapsed}
                        >
                            {section.isCollapsed ? (
                                <ChevronDown className="lucide-icon" />
                            ) : (
                                <ChevronUp className="lucide-icon collapse-icon" />
                            )}
                        </button>
                    </div>
                </div>
            </div>

            <div
                className={`section-item-container ${
                    section.isCollapsed ? 'collapsed' : 'expanded'
                }`}
            >
                <div className="section-content-wrapper">
                    <DndContext onDragEnd={handleDragEnd}>
                        <SortableContext
                            items={section.entries.map((e) => e.id)}
                            strategy={verticalListSortingStrategy}
                        >
                            <div
                                className="item-data-container"
                                style={{ width: '100%', minWidth: 0 }}
                            >
                                {section.entries.map((entry, index) => (
                                    <SectionItem
                                        key={entry.id}
                                        entry={entry}
                                        sectionKey={section.sectionType.key}
                                        profileDefaults={profileDefaults}
                                        label={itemLabel}
                                        placeholder={
                                            section.sectionType.entryHintText
                                        }
                                        displayIndex={index}
                                        resumeId={resumeId}
                                        sectionId={section.id}
                                        isReorderEnabled={isReorderEnabled}
                                        onToggleCollapse={
                                            handleEntryCollapseToggle
                                        }
                                        onEntryUpdated={(updated) =>
                                            onEntryUpdated(section.id, updated)
                                        }
                                        onEntryDelete={handleEntryDelete}
                                        onRenderRequest={onRenderRequest}
                                    />
                                ))}
                            </div>
                        </SortableContext>
                    </DndContext>

                    {section.sectionType.allowMultipleEntries && (
                        <div className="section-item-add">
                            <button
                                className="add-section-item-button"
                                onClick={() => {
                                    if (
                                        section.sectionType.key ===
                                        'key_projects'
                                    ) {
                                        setShowProjectModal(true)
                                        return
                                    } else {
                                        handleEntryAdd()
                                    }
                                }}
                            >
                                + Add {itemLabel}
                            </button>
                        </div>
                    )}
                </div>
            </div>
            <ProjectModal
                open={showProjectModal}
                onClose={() => setShowProjectModal(false)}
                onGithub={handleGithubImport}
                onManual={() => {
                    setShowProjectModal(false)
                    handleEntryAdd()
                }}
            />
            <GithubModal
                open={showGithubModal}
                isImporting={isImportingProjects}
                onClose={() => {
                    setShowGithubModal(false)
                }}
                repos={githubRepos}
                onRepoToggle={(id) => {
                    setGithubRepos((prev) =>
                        prev.map((repo) =>
                            repo.id === id
                                ? {
                                      ...repo,
                                      selected: !repo.selected,
                                  }
                                : repo
                        )
                    )
                }}
                onImport={handleImportedRepoMap}
                onClear={handleClearAllImports}
            />
            <GithubAuthModal
                open={showGithubAuthModal}
                authStatus={githubAuthStatus}
                errorMessage={githubError}
                onClose={() => handleAuthModalClose("cancel")}
            />
        </div>
    )
}

export default ResumeSection
