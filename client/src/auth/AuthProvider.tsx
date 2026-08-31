import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react'

import { APIInstance } from '../lib/api'

type AuthContextType = {
    token: string | null
    setToken: (t: string | null) => void
    /** False until the first token attempt has settled, so callers can wait
     *  instead of firing requests that are guaranteed to 401. */
    isResolved: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const STORAGE_KEY = 'orbit.reach.token'

/** Local dev token, e.g. VITE_DEV_TOKEN=dev:arnav. The server only honours
 *  the "dev:" form when DEBUG and DEV_AUTH_BYPASS are both on. */
const DEV_TOKEN: string | undefined = import.meta.env?.VITE_DEV_TOKEN

/** How long to wait for the host frame before giving up on a token. */
const HANDSHAKE_TIMEOUT_MS = 4000

function readStoredToken(): string | null {
    try {
        return window.sessionStorage.getItem(STORAGE_KEY)
    } catch {
        return null
    }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
    children,
}) => {
    const [token, setTokenState] = useState<string | null>(
        () => DEV_TOKEN || readStoredToken()
    )
    const [isResolved, setIsResolved] = useState<boolean>(
        () => Boolean(DEV_TOKEN || readStoredToken())
    )
    const pendingRefresh = useRef<((t: string | null) => void) | null>(null)

    // Surviving a reload matters: the host frame only pushes the token on its
    // own handshake, so without this a refresh logs the user out.
    const setToken = useCallback((next: string | null) => {
        setTokenState(next)
        setIsResolved(true)
        try {
            if (next) window.sessionStorage.setItem(STORAGE_KEY, next)
            else window.sessionStorage.removeItem(STORAGE_KEY)
        } catch {
            // Private browsing / blocked storage — in-memory token still works.
        }
    }, [])

    useEffect(() => {
        if (token) {
            APIInstance.defaults.headers.common['Authorization'] =
                `Bearer ${token}`
        } else {
            delete APIInstance.defaults.headers.common['Authorization']
        }
    }, [token])

    useEffect(() => {
        if (DEV_TOKEN) return

        const onMessage = (ev: MessageEvent) => {
            // Expect messages from parent with shape { type: 'REACH_TOKEN', token: '...' }
            if (!ev.data || typeof ev.data !== 'object') return
            if (ev.data.type === 'REACH_TOKEN') {
                const t = ev.data.token || null
                setToken(t)
                if (pendingRefresh.current) {
                    pendingRefresh.current(t)
                    pendingRefresh.current = null
                }
            }
            if (ev.data.type === 'REQUEST_TOKEN_ACK') {
                window.parent.postMessage({ type: 'RB_READY' }, '*')
            }
        }

        window.addEventListener('message', onMessage)
        window.parent.postMessage({ type: 'RB_READY' }, '*')

        // Standalone (not embedded, no stored token) — nothing will ever
        // answer, so stop showing "Authenticating…" forever.
        const timer = window.setTimeout(
            () => setIsResolved(true),
            HANDSHAKE_TIMEOUT_MS
        )

        return () => {
            window.removeEventListener('message', onMessage)
            window.clearTimeout(timer)
        }
    }, [setToken])

    // Called when axios receives 401: ask parent for fresh token and wait
    const requestTokenFromParent = useCallback(
        (): Promise<string | null> =>
            new Promise((resolve) => {
                if (DEV_TOKEN) {
                    resolve(DEV_TOKEN)
                    return
                }
                pendingRefresh.current = resolve
                window.parent.postMessage({ type: 'REQUEST_TOKEN' }, '*')
                setTimeout(() => {
                    if (pendingRefresh.current) {
                        pendingRefresh.current = null
                        resolve(null)
                    }
                }, 10000)
            }),
        []
    )

    useEffect(() => {
        const id = APIInstance.interceptors.response.use(
            (res) => res,
            async (error) => {
                const original = error.config
                if (
                    error.response &&
                    error.response.status === 401 &&
                    original &&
                    !original._retry
                ) {
                    original._retry = true
                    const newToken = await requestTokenFromParent()
                    if (newToken) {
                        setToken(newToken)
                        original.headers['Authorization'] = `Bearer ${newToken}`
                        return APIInstance(original)
                    }
                    // The stored token is dead — drop it so the UI can prompt.
                    setToken(null)
                }
                return Promise.reject(error)
            }
        )

        return () => APIInstance.interceptors.response.eject(id)
    }, [requestTokenFromParent, setToken])

    return (
        <AuthContext.Provider value={{ token, setToken, isResolved }}>
            {children}
        </AuthContext.Provider>
    )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
    const ctx = useContext(AuthContext)
    if (!ctx) throw new Error('useAuth must be used within AuthProvider')
    return ctx
}

export default AuthProvider
