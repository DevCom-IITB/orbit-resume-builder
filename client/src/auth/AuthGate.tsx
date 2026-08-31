import type { ReactNode } from 'react'
import { useAuth } from './AuthProvider'

/**
 * Blocks its children until authentication has settled.
 *
 * Orbit does not own its login: the token arrives by postMessage from the
 * REACH host frame. Rendering pages before it lands means every first request
 * 401s and the user sees a spurious "could not load" error.
 */
export default function AuthGate({ children }: { children: ReactNode }) {
    const { token, isResolved } = useAuth()

    if (!isResolved) {
        return (
            <div className="app-shell">
                <div
                    className="card"
                    style={{ textAlign: 'center', marginTop: '20vh' }}
                >
                    <h2>Authenticating…</h2>
                    <p className="muted">
                        Waiting for a secure token from REACH.
                    </p>
                </div>
            </div>
        )
    }

    if (!token) {
        return (
            <div className="app-shell">
                <div
                    className="card"
                    style={{ textAlign: 'center', marginTop: '20vh' }}
                >
                    <h2>Not signed in</h2>
                    <p className="muted">
                        Open Orbit from the REACH portal to sign in.
                    </p>
                    <p
                        className="muted"
                        style={{ fontSize: 12, marginTop: 12 }}
                    >
                        Running locally? Set{' '}
                        <code>VITE_DEV_TOKEN=dev:yourname</code> in{' '}
                        <code>client/.env.local</code> with{' '}
                        <code>DEV_AUTH_BYPASS=True</code> on the server.
                    </p>
                </div>
            </div>
        )
    }

    return <>{children}</>
}
