import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { api } from './lib/api.ts';
import { setTimeZone } from './lib/format.ts';
import './styles/base.css';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);
// Dates and times need the archive's time zone before anything renders. An older server has none: it used Africa/Lagos.
api.snapshot().then(s => setTimeZone(s.timeZone ?? 'Africa/Lagos'), () => {}).finally(() =>
  root.render(<StrictMode><App /></StrictMode>));
