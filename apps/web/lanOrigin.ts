import dgram from 'node:dgram';
import os from 'node:os';
import type { PreviewServer, ViteDevServer } from 'vite';

export interface NetworkAddressLike {
  address: string;
  family: string | number;
  internal: boolean;
  mac?: string;
}

export type NetworkInterfaceMap = Record<string, NetworkAddressLike[] | undefined>;

const PRIVATE_IPV4_RE = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})$/;

const VIRTUAL_INTERFACE_NAME_RE =
  /virtualbox|vbox|vmware|vmnet|hyper-v|vethernet|\bwsl\b|docker|podman|kube|virbr|^br-|veth|zerotier|tailscale|wireguard|\bwg\d+|tun\d*|tap\d*|utun|clash|mihomo|sing-box|\bmeta\b|npcap|loopback|hamachi|radmin|openvpn|nordlynx|proton|teredo|isatap|\bvpn\b/i;

const VIRTUAL_MAC_PREFIX_RE =
  /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:05:69|00:15:5d|02:42:|52:54:00)/i;

const VIRTUALBOX_HOST_ONLY_SUBNET_RE = /^192\.168\.56\./;
const WINDOWS_HOTSPOT_GATEWAY = '192.168.137.1';
const WIRELESS_OR_HOTSPOT_NAME_RE = /^(wl|wi-?fi|wlan|wlp|en0$)|无线|热点|本地连接\*/i;
const ETHERNET_NAME_RE = /^(eth|enp|eno|ens|ethernet)|以太网/i;

export function isPrivateIpv4(ip: string): boolean {
  if (!PRIVATE_IPV4_RE.test(ip)) return false;
  const parts = ip.split('.').map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
}

export function isExcludedVirtualCandidate(
  ifaceName: string,
  address: string,
  mac?: string,
): boolean {
  if (VIRTUAL_INTERFACE_NAME_RE.test(ifaceName)) return true;
  if (VIRTUALBOX_HOST_ONLY_SUBNET_RE.test(address)) return true;
  if (mac && VIRTUAL_MAC_PREFIX_RE.test(mac)) return true;
  return false;
}

function subnetTieBreaker(address: string): number {
  if (address.startsWith('192.168.')) return 3;
  if (address.startsWith('172.')) return 2;
  return 1;
}

function scoreCandidate(ifaceName: string, address: string, defaultRouteIp: string): number {
  let score = 30;
  if (address === WINDOWS_HOTSPOT_GATEWAY) {
    score = 120;
  } else if (WIRELESS_OR_HOTSPOT_NAME_RE.test(ifaceName)) {
    score = 80;
  } else if (ETHERNET_NAME_RE.test(ifaceName)) {
    score = 50;
  }
  if (defaultRouteIp && address === defaultRouteIp) {
    score += 30;
  }
  return score * 10 + subnetTieBreaker(address);
}

/**
 * Selects the best reachable private IPv4 for devices on the same WLAN or mobile hotspot,
 * excluding VirtualBox/VMware/WSL/Docker/ZeroTier/VPN virtual adapters.
 */
export function selectPreferredLanIpv4(
  interfaces: NetworkInterfaceMap,
  defaultRouteIp = '',
): string {
  let bestAddress = '';
  let bestScore = -1;

  for (const [ifaceName, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      const isIpv4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isIpv4 || entry.internal) continue;
      const address = entry.address?.trim() || '';
      if (!isPrivateIpv4(address)) continue;
      if (isExcludedVirtualCandidate(ifaceName, address, entry.mac)) continue;

      const score = scoreCandidate(ifaceName, address, defaultRouteIp);
      if (score > bestScore) {
        bestScore = score;
        bestAddress = address;
      }
    }
  }

  return bestAddress;
}

/**
 * Queries the OS routing table for the default outbound IPv4 via a UDP connect
 * without transmitting any packet. Safe for offline/air-gapped LAN environments.
 */
export function detectDefaultRouteIpv4(timeoutMs = 150): Promise<string> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // Ignore already-closed sockets.
      }
      resolve(value);
    };

    const socket = dgram.createSocket('udp4');
    const timer = setTimeout(() => finish(''), timeoutMs);
    timer.unref?.();

    socket.once('error', () => finish(''));
    try {
      socket.connect(53, '192.0.2.1', () => {
        try {
          const addr = socket.address();
          finish(typeof addr === 'object' && isPrivateIpv4(addr.address) ? addr.address : '');
        } catch {
          finish('');
        }
      });
    } catch {
      finish('');
    }
  });
}

function readServerProtocol(server: Pick<ViteDevServer | PreviewServer, 'resolvedUrls'>): string {
  const sample = server.resolvedUrls?.local?.[0] || server.resolvedUrls?.network?.[0];
  if (!sample) return 'http:';
  try {
    const proto = new URL(sample).protocol;
    return proto === 'https:' ? 'https:' : 'http:';
  } catch {
    return 'http:';
  }
}

export async function resolveLanOriginForServer(
  server: Pick<ViteDevServer | PreviewServer, 'httpServer' | 'resolvedUrls'>,
): Promise<string> {
  const info = server.httpServer?.address();
  if (!info || typeof info !== 'object' || !info.port) return '';

  const bound = info.address?.trim() || '';
  if (
    bound === '127.0.0.1' ||
    bound === '::1' ||
    bound === '::ffff:127.0.0.1' ||
    bound.toLowerCase() === 'localhost'
  ) {
    return '';
  }

  const protocol = readServerProtocol(server);
  const isWildcard = bound === '' || bound === '0.0.0.0' || bound === '::';
  if (!isWildcard) {
    const normalized = bound.startsWith('::ffff:') ? bound.slice(7) : bound;
    return isPrivateIpv4(normalized) ? `${protocol}//${normalized}:${info.port}` : '';
  }

  const defaultRouteIp = await detectDefaultRouteIpv4();
  const preferred = selectPreferredLanIpv4(os.networkInterfaces(), defaultRouteIp);
  return preferred ? `${protocol}//${preferred}:${info.port}` : '';
}
