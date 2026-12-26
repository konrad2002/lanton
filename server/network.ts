import { createSocket, type Socket } from 'node:dgram';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

export interface Neighbour {
  ip: string;
  mac: string;
}

/** Parses /proc/net/arp and keeps only entries the kernel has confirmed. */
export function parseArp(text: string): Neighbour[] {
  return text
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((c) => c.length >= 6)
    .filter((c) => (Number.parseInt(c[2]!, 16) & 2) !== 0 && c[3] !== '00:00:00:00:00:00')
    .filter((c) => !/^(docker|br-|veth|virbr|tailscale|wg|tun)/.test(c[5]!))
    .map((c) => ({ ip: c[0]!, mac: c[3]!.toLowerCase() }));
}

export function normaliseIp(ip: string): string {
  return ip.replace(/^::ffff:/i, '');
}

export function normaliseMac(mac: string): string | null {
  const hex = mac.toLowerCase().replace(/[^0-9a-f]/g, '');
  return hex.length === 12 ? hex.match(/../g)!.join(':') : null;
}

/** Phones can use a random address per network. It is marked by the second-lowest bit of the first byte. */
export function isRandomMac(mac: string): boolean {
  return (Number.parseInt(mac.slice(0, 2), 16) & 2) !== 0;
}

/** Own addresses on real network interfaces. */
export function lanAddresses(): string[] {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/^(lo|docker|br-|veth|virbr|tailscale|wg|tun)/.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

/**
 * Finds out which devices are reachable without special rights: sending any UDP packet makes the kernel
 * resolve the hardware address, and the result shows up in its neighbour table a few seconds later.
 */
export class NetworkWatcher {
  private socket: Socket | null = null;
  private byIp = new Map<string, string>();

  read(): Neighbour[] {
    try {
      const list = parseArp(readFileSync('/proc/net/arp', 'utf8'));
      this.byIp = new Map(list.map((n) => [n.ip, n.mac]));
      return list;
    } catch {
      return []; // not Linux
    }
  }

  macOf(ip: string): string | null {
    return this.byIp.get(ip) ?? this.read().find((n) => n.ip === ip)?.mac ?? null;
  }

  probe(ips: string[]): void {
    if (!this.socket) {
      this.socket = createSocket('udp4');
      this.socket.on('error', () => {});
      this.socket.unref();
    }
    for (const ip of ips) this.socket.send(Buffer.from([0]), 9, ip, () => {});
  }

  /** Probes the /24 around our own address in small groups, to notice new devices and changed addresses. */
  async sweep(): Promise<void> {
    for (const own of lanAddresses()) {
      const base = own.split('.').slice(0, 3).join('.');
      for (let i = 1; i < 255; i += 16) {
        const group = Array.from({ length: Math.min(16, 255 - i) }, (_, k) => `${base}.${i + k}`);
        this.probe(group.filter((ip) => ip !== own));
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
  }
}
