import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fortawesome/fontawesome-free/css/all.min.css';
import './styles.css';
import './shared/ui.css';
import './styles-access.css';
import './styles/headers.css';
import './styles/tabs.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Register the PWA service worker so Chrome/Android offer a real "Install
// app" option instead of a plain shortcut. See public/sw.js — it does no
// caching, it only exists to satisfy installability criteria.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-fatal — the app works fine without it, just without the
      // native "Install" prompt.
    });
  });
}
