/** Small deterministic PRNG so the sample scene is identical on every load. */
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A drawn scene to try the converter on without choosing a file: a ringed planet at dusk
 * over a mountain lake. It has smooth shading, hard silhouettes and saturated colour,
 * which between them exercise every conversion mode.
 */
export function sampleScene(): ImageData {
  const W = 960;
  const H = 1200;
  const horizon = H * 0.64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const random = mulberry(7);

  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#1a1c5c');
  sky.addColorStop(0.4, '#5b2f9a');
  sky.addColorStop(0.72, '#e0578a');
  sky.addColorStop(1, '#ffc46b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizon);

  for (let i = 0; i < 150; i++) {
    const y = random() * horizon * 0.6;
    const size = random() < 0.12 ? 3.4 : 1.8;
    ctx.fillStyle = `rgba(255,255,255,${0.35 + random() * 0.65})`;
    ctx.beginPath();
    ctx.arc(random() * W, y, size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Planet: a sphere lit from the upper left, with a tilted ring passing behind and in front.
  const px = W * 0.5;
  const py = H * 0.29;
  const radius = 200;
  const ring = (front: boolean) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-0.22);
    ctx.scale(1, 0.3);
    ctx.lineWidth = 58;
    ctx.strokeStyle = '#ffe9bd';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.6, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 16;
    ctx.strokeStyle = '#ff9fb4';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.98, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  ring(false);
  const body = ctx.createRadialGradient(px - radius * 0.42, py - radius * 0.46, radius * 0.08, px, py, radius);
  body.addColorStop(0, '#fff3cf');
  body.addColorStop(0.3, '#ffbf7a');
  body.addColorStop(0.68, '#c9508a');
  body.addColorStop(1, '#2c1250');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fill();
  ring(true);

  // Ridges, far to near: each is a sum of sines so the outline is irregular but smooth.
  const ridges = [
    { base: 0.8, height: 110, color: '#a04f96', seed: 1.3 },
    { base: 0.9, height: 140, color: '#5f2c7c', seed: 4.1 },
    { base: 0.98, height: 110, color: '#241340', seed: 8.7 },
  ];
  for (const ridge of ridges) {
    ctx.fillStyle = ridge.color;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    for (let x = 0; x <= W; x += 6) {
      const t = x / W;
      const wave =
        Math.sin(t * 5.1 + ridge.seed) * 0.5 +
        Math.sin(t * 12.7 + ridge.seed * 2.3) * 0.28 +
        Math.sin(t * 31 + ridge.seed * 5.9) * 0.12;
      ctx.lineTo(x, horizon * ridge.base - (wave * 0.5 + 0.5) * ridge.height);
    }
    ctx.lineTo(W, horizon);
    ctx.closePath();
    ctx.fill();
  }

  // Lake: the sky mirrored and darkened, broken by bright ripples under the planet.
  const lake = ctx.createLinearGradient(0, horizon, 0, H);
  lake.addColorStop(0, '#f0a069');
  lake.addColorStop(0.3, '#a8477f');
  lake.addColorStop(1, '#1b1650');
  ctx.fillStyle = lake;
  ctx.fillRect(0, horizon, W, H - horizon);
  for (let i = 0; i < 70; i++) {
    const depth = random();
    const y = horizon + 10 + depth * (H - horizon - 20);
    const span = 30 + (1 - depth) * 150 * random();
    const x = px + (random() - 0.5) * (120 + depth * 520);
    ctx.fillStyle = `rgba(255,224,170,${0.18 + (1 - depth) * 0.55})`;
    ctx.fillRect(x - span / 2, y, span, 3 + depth * 5);
  }

  return ctx.getImageData(0, 0, W, H);
}
