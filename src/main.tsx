import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from "react-error-boundary";
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'sonner';

import { AppRoutes } from './Routes.tsx'
import { ErrorFallback } from './ErrorFallback.tsx'
import { AuthProvider } from './providers/AuthProvider.tsx'

import "./main.css"
import "./styles/theme.css"
import "./index.css"

// Load Microsoft Clarity only in production when explicitly configured via env var
const clarityProjectId = import.meta.env.VITE_CLARITY_PROJECT_ID;
if (import.meta.env.PROD && clarityProjectId) {
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.clarity.ms/tag/${encodeURIComponent(clarityProjectId)}`;
  document.head.appendChild(script);
}

// Register Service Worker for background notifications
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(registration => {
        console.log('Service Worker registered');
        
        // Request periodic background sync if supported
        const periodicSync = (registration as ServiceWorkerRegistration & { periodicSync?: { register: (tag: string, options: { minInterval: number }) => Promise<void> } }).periodicSync;
        if (periodicSync) {
          periodicSync.register('check-overdue-todos', {
            minInterval: 60 * 1000 // 1 minute
          }).catch(err => {
            // Periodic sync requires HTTPS and proper permissions - silently fail in development
            if (!(err instanceof DOMException && err.name === 'NotAllowedError')) {
              console.warn('Periodic sync registration failed:', err);
            }
          });
        }
      })
      .catch(err => console.error('Service Worker registration failed:', err));
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary FallbackComponent={ErrorFallback}>
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
        <Toaster position="bottom-right" />
      </AuthProvider>
    </BrowserRouter>
   </ErrorBoundary>
)
