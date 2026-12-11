import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { DevPage } from './components/DevPage.tsx';
import { isDev } from './lib/debug.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isDev() ? <DevPage /> : <App />}</StrictMode>,
);
