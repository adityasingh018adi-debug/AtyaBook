import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { call } from './api';

window.addEventListener('error', (e) => { void call('log.renderer', 'error', `${e.message} @ ${e.filename}:${e.lineno}`).catch(() => {}); });
window.addEventListener('unhandledrejection', (e) => { void call('log.renderer', 'error', String(e.reason?.stack ?? e.reason)).catch(() => {}); });

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
