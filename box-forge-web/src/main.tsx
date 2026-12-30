import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App.tsx'
import { ErrorBoundary } from './shared/components/ErrorBoundary'
import { installGlobalErrorHandlers } from './lib/logger'

const cleanupGlobalHandlers = installGlobalErrorHandlers()
if (import.meta.hot) {
  import.meta.hot.dispose(() => cleanupGlobalHandlers())
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
