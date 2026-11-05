import { useEffect } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import EditorApp from '../App'
import AuthGate from '../auth/AuthGate'
import { isFromReach } from '../auth/reachMessaging'
import Home from './pages/Home'
import Wizard from '../wizard/Wizard'

function App() {
    const navigate = useNavigate()

    // The REACH host frame can push us back to the resume list.
    useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            if (isFromReach(event) && event.data?.type === 'NAVIGATE_HOME') {
                navigate('/home')
            }
        }
        window.addEventListener('message', handleMessage)
        return () => window.removeEventListener('message', handleMessage)
    }, [navigate])

    return (
        <AuthGate>
            <Routes>
                <Route path="/" element={<Navigate to="/home" replace />} />
                <Route path="/home" element={<Home />} />
                <Route path="/new" element={<Wizard />} />
                <Route path="/editor/:resumeId" element={<EditorApp />} />
                <Route
                    path="/editor"
                    element={<Navigate to="/home" replace />}
                />
                <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
        </AuthGate>
    )
}

export default App
