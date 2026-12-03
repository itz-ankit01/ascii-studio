import { engine } from './engine';
import { sampleScene } from './sample';

export const ACCEPT = 'image/*,video/mp4,video/webm,video/quicktime,.gif';

/** Open the system file dialog. Must be called from a click or key handler. */
export function chooseFile(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPT;
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void engine.open(file);
  };
  input.click();
}

export function loadSample(): void {
  engine.setStill(sampleScene(), 'sample-scene.png');
}

/** First file carried by a drop or paste, if any. */
export function fileFrom(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of data.items) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return data.files[0] ?? null;
}
