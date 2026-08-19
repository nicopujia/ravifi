/**
 * The client entry point: mount React, then register the service worker.
 *
 * The worker registration happens after mount and never blocks it. `registerType: 'prompt'` in
 * `vite.config.ts` means a new worker waits rather than taking over a running tab; it activates on
 * the next launch, which is the calm behaviour for a journal that may hold a dirty form
 * (`architecture/06-client-architecture.md` § PWA shell).
 *
 * There is no inline script in `index.html`, so this module — bundled to a hashed file — is the
 * only script the page loads.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles/base.css';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('The #root element is missing from index.html.');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Registration is what makes offline shell loading and push delivery possible. A browser without
// service workers simply keeps working online-only.
registerSW({ immediate: true });
