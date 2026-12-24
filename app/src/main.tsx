import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { DevPage } from './components/DevPage.tsx';
import { isDev } from './lib/debug.ts';
import { joinTabs } from './lib/state/tabs.ts';

// a tab started while another clears or restores the setup waits for it before reading anything
void joinTabs().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>{isDev() ? <DevPage /> : <App />}</StrictMode>,
  ),
);
