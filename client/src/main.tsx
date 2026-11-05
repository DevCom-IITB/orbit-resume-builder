import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './styles/index.css'
import App from './app/App'
import { AuthProvider } from './auth/AuthProvider'
import SharedReview from './app/pages/SharedReview'

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <AuthProvider>
            <BrowserRouter>
                <Routes>
                    {/* Public review links work without signing in. */}
                    <Route path="/shared/:token" element={<SharedReview />} />
                    <Route path="*" element={<App />} />
                </Routes>
            </BrowserRouter>
        </AuthProvider>
    </StrictMode>
)
