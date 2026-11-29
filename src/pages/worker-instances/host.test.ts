import { describe, expect, it } from 'vitest';
import {
  HOST_STATUS_STALE_THRESHOLD_MS,
  diskRows,
  formatLoadAverage,
  isHostStatusStale,
  memoryUsage,
  osLabel,
  sortedLabels,
} from './host';
import { hostInfo, hostStatus } from './test-fixtures';

describe('osLabel', () => {
  it('joins the OS name and version', () => {
    expect(osLabel(hostInfo())).toBe('Ubuntu 24.04');
  });

  it('shows what is reported and a dash when nothing is', () => {
    expect(osLabel(hostInfo({ osVersion: '' }))).toBe('Ubuntu');
    expect(osLabel(hostInfo({ osName: '', osVersion: '' }))).toBe('-');
  });
});

describe('memoryUsage', () => {
  it('computes the used bytes and share from total and available memory', () => {
    expect(memoryUsage(hostInfo({ memoryTotalBytes: '1000' }), hostStatus({ memoryAvailableBytes: '250' })))
      .toEqual({ usedBytes: 750, ratio: 0.75 });
  });

  it('is undefined when the total is zero or malformed', () => {
    expect(memoryUsage(hostInfo({ memoryTotalBytes: '0' }), hostStatus())).toBeUndefined();
    expect(memoryUsage(hostInfo({ memoryTotalBytes: 'x' }), hostStatus())).toBeUndefined();
  });

  it('treats more available than total memory as nothing used', () => {
    expect(memoryUsage(hostInfo({ memoryTotalBytes: '1000' }), hostStatus({ memoryAvailableBytes: '2000' })))
      .toEqual({ usedBytes: 0, ratio: 0 });
  });
});

describe('diskRows', () => {
  const root = { mountPoint: '/', fileSystem: 'ext4', kind: 'ssd', totalBytes: '1000' };
  const data = { mountPoint: '/data', fileSystem: 'btrfs', kind: 'hdd', totalBytes: '4000' };

  it('joins capacity and availability by mount point in host info order', () => {
    const rows = diskRows(
      hostInfo({ disks: [root, data] }),
      hostStatus({ disks: [{ mountPoint: '/data', availableBytes: '1000' }, { mountPoint: '/', availableBytes: '900' }] }),
    );
    expect(rows).toEqual([
      { mountPoint: '/', fileSystem: 'ext4', kind: 'ssd', totalBytes: 1000, availableBytes: 900, usedRatio: 0.1 },
      { mountPoint: '/data', fileSystem: 'btrfs', kind: 'hdd', totalBytes: 4000, availableBytes: 1000, usedRatio: 0.75 },
    ]);
  });

  it('keeps a disk without availability and leaves its usage unknown', () => {
    expect(diskRows(hostInfo({ disks: [root] }), undefined)).toEqual([
      { mountPoint: '/', fileSystem: 'ext4', kind: 'ssd', totalBytes: 1000, availableBytes: undefined, usedRatio: undefined },
    ]);
  });

  it('keeps availability reported for a mount point missing from host info', () => {
    expect(diskRows(hostInfo({ disks: [] }), hostStatus({ disks: [{ mountPoint: '/mnt', availableBytes: '10' }] }))).toEqual([
      { mountPoint: '/mnt', fileSystem: undefined, kind: undefined, totalBytes: undefined, availableBytes: 10, usedRatio: undefined },
    ]);
  });

  it('leaves the usage unknown for a zero-sized disk', () => {
    const rows = diskRows(
      hostInfo({ disks: [{ ...root, totalBytes: '0' }] }),
      hostStatus({ disks: [{ mountPoint: '/', availableBytes: '0' }] }),
    );
    expect(rows[0].usedRatio).toBeUndefined();
  });

  it('is empty when neither side reports a disk', () => {
    expect(diskRows(hostInfo({ disks: [] }), hostStatus({ disks: [] }))).toEqual([]);
  });
});

describe('isHostStatusStale', () => {
  const lastHeartbeat = '1700000030000';

  it('is fresh when collected close to the last heartbeat', () => {
    expect(isHostStatusStale(hostStatus({ updatedAt: '1700000029500' }), lastHeartbeat)).toBe(false);
  });

  it('is fresh at exactly the threshold and stale just beyond it', () => {
    const atThreshold = String(1700000030000 - HOST_STATUS_STALE_THRESHOLD_MS);
    const beyond = String(1700000030000 - HOST_STATUS_STALE_THRESHOLD_MS - 1);
    expect(isHostStatusStale(hostStatus({ updatedAt: atThreshold }), lastHeartbeat)).toBe(false);
    expect(isHostStatusStale(hostStatus({ updatedAt: beyond }), lastHeartbeat)).toBe(true);
  });

  it('is fresh when the status is newer than the heartbeat', () => {
    expect(isHostStatusStale(hostStatus({ updatedAt: '1700000040000' }), lastHeartbeat)).toBe(false);
  });

  it('is not stale when either timestamp is missing or invalid', () => {
    expect(isHostStatusStale(undefined, lastHeartbeat)).toBe(false);
    expect(isHostStatusStale(hostStatus({ updatedAt: '0' }), lastHeartbeat)).toBe(false);
    expect(isHostStatusStale(hostStatus(), 'invalid')).toBe(false);
  });
});

describe('formatLoadAverage', () => {
  it('shows the load average with its share of the logical CPUs', () => {
    expect(formatLoadAverage(2, 8)).toBe('2.00 (25%)');
  });

  it('shows the load average alone without a CPU count', () => {
    expect(formatLoadAverage(1.234, 0)).toBe('1.23');
  });
});

describe('sortedLabels', () => {
  it('sorts labels by key', () => {
    expect(sortedLabels({ zone: 'home', role: 'gpu' })).toEqual([['role', 'gpu'], ['zone', 'home']]);
  });

  it('is empty without labels', () => {
    expect(sortedLabels({})).toEqual([]);
  });
});
