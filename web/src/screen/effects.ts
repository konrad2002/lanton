/** Confetti on a canvas over everything. Skipped when the system asks for less motion. */
export function confetti(colors: string[], ms = 6000): () => void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  document.body.append(canvas);
  const c = canvas.getContext('2d')!;
  const parts = Array.from({ length: 220 }, (_, i) => ({
    x: Math.random() * canvas.width,
    y: -Math.random() * canvas.height * 0.8,
    w: 8 + Math.random() * 12,
    h: 6 + Math.random() * 8,
    vx: (Math.random() - 0.5) * 120,
    vy: 220 + Math.random() * 300,
    a: Math.random() * 6,
    va: (Math.random() - 0.5) * 8,
    color: colors[i % colors.length]!,
  }));
  const start = performance.now();
  let last = start;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    canvas.remove();
  };
  const draw = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.globalAlpha = Math.min(1, Math.max(0, (start + ms - t) / 1000));
    for (const p of parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a += p.va * dt;
      if (p.y > canvas.height + 20 && t < start + ms - 2500) p.y = -20;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.a);
      c.fillStyle = p.color;
      c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.a * 1.7)));
      c.restore();
    }
    if (t < start + ms) frame = requestAnimationFrame(draw);
    else stop();
  };
  frame = requestAnimationFrame(draw);
  return stop;
}

let audio: AudioContext | null = null;

/** Browsers only allow sound after a click, so the projector page has a button for it. */
export async function enableSound(): Promise<void> {
  audio ??= new AudioContext();
  await audio.resume();
  play('blip');
}

const TUNES = {
  blip: [[880, 0, 0.08]],
  notice: [
    [660, 0, 0.12],
    [880, 0.13, 0.2],
  ],
  fanfare: [
    [392, 0, 0.14],
    [523, 0.15, 0.14],
    [659, 0.3, 0.14],
    [784, 0.45, 0.3],
    [659, 0.78, 0.12],
    [784, 0.92, 0.7],
  ],
} satisfies Record<string, [number, number, number][]>;

export function play(name: keyof typeof TUNES): void {
  if (audio?.state !== 'running') return;
  const now = audio.currentTime + 0.02;
  for (const [freq, at, len] of TUNES[name] as [number, number, number][]) {
    for (const [mult, type, gain] of [
      [1, 'sawtooth', 0.06],
      [0.5, 'square', 0.03],
    ] as const) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = type;
      o.frequency.value = freq * mult;
      g.gain.setValueAtTime(0, now + at);
      g.gain.linearRampToValueAtTime(gain, now + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + len);
      o.connect(g).connect(audio.destination);
      o.start(now + at);
      o.stop(now + at + len + 0.05);
    }
  }
}
