import { createRoot } from 'react-dom/client';
import './ui/style.css';
import { App } from './shell/App.tsx';

createRoot(document.getElementById('root')!).render(<App />);
