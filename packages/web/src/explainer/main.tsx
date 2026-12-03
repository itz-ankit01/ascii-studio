import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import '../index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FigureIsland, SourcePicker, isFigureName, prepare } from './islands';

const picker = document.getElementById('source-picker');
if (picker) {
  createRoot(picker).render(
    <StrictMode>
      <SourcePicker />
    </StrictMode>,
  );
}

// Each figure replaces its static caption once the font it is measured in has loaded.
void prepare().then(() => {
  for (const slot of document.querySelectorAll<HTMLElement>('[data-figure]')) {
    const name = slot.dataset.figure;
    if (!isFigureName(name)) continue;
    createRoot(slot).render(
      <StrictMode>
        <FigureIsland name={name} />
      </StrictMode>,
    );
  }
});
