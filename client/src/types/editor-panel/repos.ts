export type Repo = {
    id: number
    name: string
    fullName: string
    owner: string
    description: string
    language: string
    stars: number
    htmlUrl: string
    isPrivate: boolean
    selected: boolean
}

export type Project = {
    id: string
    title: string
    language: string
    readme: string
    generation: boolean
}
