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
    const [githubRepos, setGithubRepos] = useState<Repo[]>([])
    const [showGithubAuthModal, setShowGithubAuthModal] = useState(false)
    const [githubAuthStatus, setGithubAuthStatus] = useState<
        'auth' | 'fetch' | 'error'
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

    const handleGithubImport = async () => {
        setShowProjectModal(false)
        // Change this to an API call to check if connected to github
        try {
            const connected = await getGithubStatus()

            if (connected) {
                setGithubAuthStatus('fetch')
                setShowGithubAuthModal(true)

                const repos = await getGithubRepositories()

                setGithubRepos(
                    repos.map((repo: Repo) => ({
                        ...repo,
                        selected: false,
                    }))
                )

                setShowGithubAuthModal(false)
                setGithubAuthStatus('fetch')
                setShowGithubModal(true)

                return
            }

            const redirectTo = window.location.pathname + window.location.search

            const authorizationUrl = await getGithubAuthorizationUrl(redirectTo)

            const popup = window.open(
                authorizationUrl,
                'github-oauth',
                'popup,width=700,height=800,left=300,top=100'
            )

            setGithubAuthStatus('auth')
            setShowGithubAuthModal(true)

            const timer = window.setInterval(async () => {
                if (!popup || popup.closed) {
                    clearInterval(timer)

                    const connected = await getGithubStatus()

                    if (!connected) {
                        setGithubAuthStatus('error')

                        setTimeout(() => {
                            setShowGithubAuthModal(false)
                        }, 2000)
                        return
                    } else {
                        setShowGithubModal(true)
                    }

                    setGithubAuthStatus('fetch')

                    const repos = await getGithubRepositories()

                    console.log(repos)

                    setGithubRepos(
                        repos.map((repo: Repo) => ({
                            ...repo,
                            selected: false,
                        }))
                    )

                    setTimeout(() => {
                        setShowGithubAuthModal(false)
                        // setGithubAuthStatus('idle')
                        // setShowGithubModal(true)
                    }, 2000)
                }
            }, 500)
        } catch (error) {
            console.error('Failed to start GitHub OAuth:', error)
        }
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
                onClose={handleAuthModalClose}
            />
        </div>
    )
}

export default ResumeSection
