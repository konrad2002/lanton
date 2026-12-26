import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Store } from './store.ts';
import { UserError } from './store.ts';

const MAX_PHOTO = 3 * 1024 * 1024;

/** Goes by content, not by what the browser claims. */
export function imageType(b: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
    return 'webp';
  return null;
}

export class Files {
  readonly photos: string;
  readonly steam: string;
  readonly backups: string;
  private missing = new Map<number, number>();

  constructor(dataDir: string) {
    this.photos = join(dataDir, 'photos');
    this.steam = join(dataDir, 'cache', 'steam');
    this.backups = join(dataDir, 'backups');
    for (const d of [this.photos, this.steam, this.backups]) mkdirSync(d, { recursive: true });
  }

  savePhoto(data: Buffer): string {
    if (data.length > MAX_PHOTO) throw new UserError('Das Bild ist zu groß');
    const type = imageType(data);
    if (!type) throw new UserError('Bitte ein JPG-, PNG- oder WebP-Bild verwenden');
    const name = `${randomBytes(10).toString('hex')}.${type}`;
    writeFileSync(join(this.photos, name), data);
    return name;
  }

  savePhotoUrl(dataUrl: string): string {
    const m = dataUrl.match(/^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw new UserError('Das Bild ist unlesbar');
    return this.savePhoto(Buffer.from(m[1]!, 'base64'));
  }

  deletePhoto(url: string | null): void {
    const name = url?.match(/^\/photos\/([0-9a-f]{20}\.\w+)$/)?.[1];
    if (name) rmSync(join(this.photos, name), { force: true });
  }

  async download(url: string): Promise<Buffer> {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_PHOTO) throw new Error('too large');
    return data;
  }

  /** Steam game art, fetched once and kept, so the pages also work without internet. */
  async steamArt(appId: number): Promise<string | null> {
    const file = join(this.steam, `${appId}.jpg`);
    if (existsSync(file)) return file;
    if (Date.now() - (this.missing.get(appId) ?? 0) < 3_600_000) return null;
    const urls = [`https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`];
    try {
      for (let i = 0; i < urls.length; i++) {
        try {
          const data = await this.download(urls[i]!);
          if (imageType(data) !== 'jpg') continue;
          writeFileSync(file, data);
          return file;
        } catch {
          if (i > 0) continue;
          // Newer games keep their art under an address only the store knows.
          const res = await fetch(
            `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=basic`,
            { signal: AbortSignal.timeout(10_000) },
          );
          const info = (await res.json()) as Record<string, { data?: { header_image?: string } }>;
          const image = info[appId]?.data?.header_image;
          if (image && /^https:\/\/[\w.-]+\.steamstatic\.com\//.test(image)) urls.push(image);
        }
      }
    } catch {
      // no internet
    }
    this.missing.set(appId, Date.now());
    return null;
  }

  private list(): string[] {
    return readdirSync(this.backups)
      .filter((f) => /^\d{8}-\d{6}\.db$/.test(f))
      .sort();
  }

  /** Consistent copy of the database while it is in use. Keeps the newest 60. */
  backup(store: Store): void {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const name = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.db`;
    const file = join(this.backups, name);
    if (existsSync(file)) return;
    store.db.raw.prepare('VACUUM INTO ?').run(file);
    for (const old of this.list().slice(0, -60)) rmSync(join(this.backups, old), { force: true });
  }

  backupInfo(): { lastAt: number | null; count: number } {
    const list = this.list();
    const m = list.at(-1)?.match(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/);
    return {
      count: list.length,
      lastAt: m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime() : null,
    };
  }
}
