import { describe, expect, it } from 'vitest';
import {
  isExcludedVirtualCandidate,
  isPrivateIpv4,
  resolveLanOriginForServer,
  selectPreferredLanIpv4,
  type NetworkInterfaceMap,
} from '../lanOrigin';

const entry = (address: string, mac = 'c0:35:32:75:66:9b', internal = false) => ({
  address,
  family: 'IPv4' as const,
  internal,
  mac,
});

describe('lanOrigin selection for WLAN and mobile hotspot sharing', () => {
  it('validates RFC1918 private IPv4 ranges and excludes virtual/VPN adapters', () => {
    expect(isPrivateIpv4('10.252.36.96')).toBe(true);
    expect(isPrivateIpv4('172.20.10.3')).toBe(true);
    expect(isPrivateIpv4('192.168.137.1')).toBe(true);
    expect(isPrivateIpv4('127.0.0.1')).toBe(false);
    expect(isPrivateIpv4('169.254.12.34')).toBe(false);
    expect(isPrivateIpv4('100.64.0.5')).toBe(false);
    expect(isPrivateIpv4('8.8.8.8')).toBe(false);

    expect(isExcludedVirtualCandidate('以太网 4', '192.168.56.1', '0a:00:27:00:00:16')).toBe(true);
    expect(isExcludedVirtualCandidate('ZeroTier One [abc]', '10.1.1.23', 'aa:bb:cc:dd:ee:ff')).toBe(true);
    expect(isExcludedVirtualCandidate('vEthernet (WSL)', '172.28.16.1', '00:15:5d:aa:bb:cc')).toBe(true);
    expect(isExcludedVirtualCandidate('VMware Network Adapter VMnet8', '192.168.19.1', '00:50:56:c0:00:08')).toBe(true);
    expect(isExcludedVirtualCandidate('WLAN', '10.252.36.96', 'c0:35:32:75:66:9b')).toBe(false);
  });

  it('prefers real WLAN over VirtualBox host-only and ZeroTier VPN on multi-adapter hosts', () => {
    const interfaces: NetworkInterfaceMap = {
      '以太网 4': [entry('192.168.56.1', '0a:00:27:00:00:16')],
      'ZeroTier One [e6d75ed3f2add843]': [entry('10.1.1.23', '2a:1b:3c:4d:5e:6f')],
      WLAN: [entry('10.252.36.96', 'c0:35:32:75:66:9b')],
    };
    expect(selectPreferredLanIpv4(interfaces, '10.252.36.96')).toBe('10.252.36.96');
  });

  it('selects phone hotspot WLAN IP while ignoring VirtualBox and WSL adapters', () => {
    const iosHotspot: NetworkInterfaceMap = {
      '以太网 4': [entry('192.168.56.1', '0a:00:27:00:00:16')],
      'vEthernet (WSL)': [entry('172.28.16.1', '00:15:5d:11:22:33')],
      WLAN: [entry('172.20.10.3', 'c0:35:32:75:66:9b')],
    };
    expect(selectPreferredLanIpv4(iosHotspot, '172.20.10.3')).toBe('172.20.10.3');

    const androidHotspot: NetworkInterfaceMap = {
      '以太网 4': [entry('192.168.56.1', '0a:00:27:00:00:16')],
      WLAN: [entry('192.168.43.18', 'c0:35:32:75:66:9b')],
    };
    expect(selectPreferredLanIpv4(androidHotspot, '192.168.43.18')).toBe('192.168.43.18');
  });

  it('prioritizes Windows Mobile Hotspot gateway when this host is sharing a hotspot', () => {
    const hostingHotspot: NetworkInterfaceMap = {
      WLAN: [entry('10.252.36.96', 'c0:35:32:75:66:9b')],
      '本地连接* 10': [entry('192.168.137.1', 'c2:35:32:75:66:9b')],
    };
    expect(selectPreferredLanIpv4(hostingHotspot, '10.252.36.96')).toBe('192.168.137.1');
  });

  it('uses physical Ethernet when no WLAN exists', () => {
    const wiredOnly: NetworkInterfaceMap = {
      '以太网': [entry('192.168.1.20', 'd8:5e:d3:11:22:33')],
      '以太网 4': [entry('192.168.56.1', '0a:00:27:00:00:16')],
    };
    expect(selectPreferredLanIpv4(wiredOnly, '192.168.1.20')).toBe('192.168.1.20');
  });

  it('returns empty string when only virtual or VPN adapters exist', () => {
    const virtualOnly: NetworkInterfaceMap = {
      '以太网 4': [entry('192.168.56.1', '0a:00:27:00:00:16')],
      'VMware Network Adapter VMnet1': [entry('192.168.100.1', '00:50:56:c0:00:01')],
      docker0: [entry('172.17.0.1', '02:42:ac:11:00:01')],
      'ZeroTier One': [entry('10.1.1.23', '2a:1b:3c:4d:5e:6f')],
      tailscale0: [entry('100.100.100.100', '00:00:00:00:00:00')],
    };
    expect(selectPreferredLanIpv4(virtualOnly, '10.1.1.23')).toBe('');
  });

  it('returns empty string for loopback bindings and preserves explicit LAN bindings', async () => {
    const loopbackServer = {
      httpServer: { address: () => ({ address: '127.0.0.1', port: 4173, family: 'IPv4' }) },
      resolvedUrls: { local: ['http://localhost:4173/'], network: [] },
    } as unknown as Parameters<typeof resolveLanOriginForServer>[0];
    expect(await resolveLanOriginForServer(loopbackServer)).toBe('');

    const explicitLanServer = {
      httpServer: { address: () => ({ address: '192.168.1.50', port: 4173, family: 'IPv4' }) },
      resolvedUrls: { local: [], network: ['http://192.168.1.50:4173/'] },
    } as unknown as Parameters<typeof resolveLanOriginForServer>[0];
    expect(await resolveLanOriginForServer(explicitLanServer)).toBe('http://192.168.1.50:4173');
  });
});
