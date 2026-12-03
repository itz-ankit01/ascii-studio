import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/700.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useStore } from './store';

const root = document.getElementById('root')!;
// A landing page can open the tool on a particular look, whatever was used last time.
const preset = root.dataset.preset;
if (preset) useStore.getState().applyPreset(preset);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
