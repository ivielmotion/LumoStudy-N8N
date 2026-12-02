/// <reference types="vite/client" />

import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { isPublishedWorkspace } from './services/apiTransport';

async function mountApp() {
  let publicView = false;

  if (import.meta.env.PROD && !isPublishedWorkspace()) {
    try {
      const response = await fetch('/api/web-session', { signal: AbortSignal.timeout(5000) });
      // The desktop server serves its regular HTML fallback for Vercel-only routes.
      if (!response.ok) {
        publicView = true;
      } else if (response.headers.get('content-type')?.includes('application/json')) {
        const session = await response.json();
        publicView = session.authenticated !== true;
      } else {
        publicView = !(response.headers.get('content-type')?.includes('text/html'));
      }
    } catch {
      publicView = true;
    }
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App publicView={publicView} />
    </StrictMode>,
  );
}

void mountApp();
