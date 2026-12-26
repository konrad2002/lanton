import { ACHIEVEMENTS, type Person, type PersonStat, type Team } from '../../shared/types.ts';
import { displayName } from '../../shared/util.ts';
import { duration, inkOn, points } from './format.ts';

/** Draws a personal summary as a picture in story format and saves it. */
export async function drawCard({
  person,
  team,
  stats,
  eventName,
  earned,
}: {
  person: Person;
  team: Team | undefined;
  stats: PersonStat;
  eventName: string;
  earned: string[];
}): Promise<void> {
  const W = 1080;
  const H = 1620;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const color = team?.color ?? '#6b7078';
  const head = '"Big Shoulders Display Variable", Impact, sans-serif';
  const body = 'Barlow, sans-serif';
  await document.fonts.load(`900 100px ${head}`);
  await document.fonts.load(`600 40px ${body}`);

  c.fillStyle = '#15171b';
  c.fillRect(0, 0, W, H);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(W, 0);
  c.lineTo(W, 640);
  c.lineTo(0, 840);
  c.fill();

  const fit = (text: string, max: number, size: number, weight: number, font: string) => {
    for (let s = size; s > 20; s -= 4) {
      c.font = `${weight} ${s}px ${font}`;
      if (c.measureText(text).width <= max) return;
    }
  };
  const cy = 420;
  c.save();
  c.beginPath();
  c.arc(W / 2, cy, 230, 0, Math.PI * 2);
  c.fillStyle = '#15171b';
  c.fill();
  c.clip();
  let drawn = false;
  if (person.photo) {
    try {
      const img = new Image();
      img.src = person.photo;
      await img.decode();
      c.drawImage(img, W / 2 - 220, cy - 220, 440, 440);
      drawn = true;
    } catch {
      // the first letter is used instead
    }
  }
  c.restore();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (!drawn) {
    c.fillStyle = '#f3f0e8';
    c.font = `900 240px ${head}`;
    c.fillText([...displayName(person)][0]!.toUpperCase(), W / 2, cy + 10);
  }
  c.fillStyle = inkOn(color);
  fit(eventName, W - 160, 72, 800, head);
  c.fillText(eventName, W / 2, 100);

  c.fillStyle = '#f3f0e8';
  fit(displayName(person), W - 120, 150, 900, head);
  c.fillText(displayName(person), W / 2, 920);

  const facts: [string, string][] = [
    [String(stats.matches), 'Matches'],
    [String(stats.wins), 'Siege'],
    [points(stats.pointsWon), 'Punkte'],
  ];
  facts.forEach(([value, label], i) => {
    const x = (W / 6) * (2 * i + 1);
    c.fillStyle = '#f3f0e8';
    c.font = `900 150px ${head}`;
    c.fillText(value, x, 1110);
    c.fillStyle = '#a9adb5';
    c.font = `600 38px ${body}`;
    c.fillText(label, x, 1205);
  });
  c.fillStyle = '#f3f0e8';
  const total = `${duration(stats.funMs + stats.versusMs)} gespielt${stats.topGame ? `, am meisten ${stats.topGame}` : ''}`;
  fit(total, W - 120, 44, 600, body);
  c.fillText(total, W / 2, 1320);
  const badges = ACHIEVEMENTS.filter((a) => earned.includes(a.key));
  c.font = '84px sans-serif';
  c.fillText(
    badges
      .slice(0, 7)
      .map((b) => b.icon)
      .join(' '),
    W / 2,
    1460,
  );

  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = `${displayName(person).replace(/[^\p{L}\p{N}]+/gu, '-')}.png`;
  link.click();
}
