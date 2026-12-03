import type { TextTargetId } from '@ascii-studio/core';
import { useState } from 'react';
import { saveGif, saveHtml } from '../lib/export';
import { useStore } from '../store';
import { ImageExport, type ImageChoice } from './ImageExport';
import { TextExport } from './TextExport';
import { Button } from './ui';

export function Export() {
  const ready = useStore((s) => s.grid !== null);
  const animated = useStore((s) => s.input === 'file' && (s.source?.frames ?? 0) > 1);
  const busy = useStore((s) => s.progress !== null);
  const [textOpen, setTextOpen] = useState(false);
  const [textTarget, setTextTarget] = useState<TextTargetId>('plain');
  const [imageOpen, setImageOpen] = useState(false);
  const [imageChoice, setImageChoice] = useState<ImageChoice>({ format: 'png', size: 'screen', kind: 'text' });

  const still = animated ? ' of the frame on screen' : '';

  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Export">
      <Button
        disabled={!ready}
        aria-haspopup="dialog"
        onClick={() => setTextOpen(true)}
        title={`Copy or save the characters${still}, fitted for Discord, Slack, GitHub or a terminal`}
      >
        Text
      </Button>
      <Button disabled={!ready} onClick={saveHtml} title={`Download a web page${still} that keeps the colours`}>
        .html
      </Button>
      <Button
        variant={animated ? 'outline' : 'solid'}
        disabled={!ready}
        aria-haspopup="dialog"
        onClick={() => setImageOpen(true)}
        title={`Save the picture${still} as PNG, at screen or print size, or as SVG`}
      >
        Image
      </Button>
      {animated && (
        <Button variant="solid" disabled={!ready || busy} onClick={() => void saveGif()} title="Download every frame as an animated ASCII GIF">
          Animated .gif
        </Button>
      )}
      {imageOpen && <ImageExport initial={imageChoice} onChange={setImageChoice} onClose={() => setImageOpen(false)} />}
      {textOpen && <TextExport initialTarget={textTarget} onTarget={setTextTarget} onClose={() => setTextOpen(false)} />}
    </div>
  );
}
