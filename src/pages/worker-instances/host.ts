import { formatPercent, parseTimestamp } from '@/lib/format';
import type { HostInfo, HostStatus } from '@/lib/grpc/jobworkerp/data/worker_instance';

/**
 * A heartbeat that fails to collect the host status keeps the previous one.
 * The heartbeat time comes from the Redis server clock and updatedAt from the
 * worker host clock, so the margin absorbs collection time and clock skew.
 */
export const HOST_STATUS_STALE_THRESHOLD_MS = 10_000;

interface Usage {
  usedBytes: number;
  ratio: number;
}

interface DiskRow {
  mountPoint: string;
  fileSystem: string | undefined;
  kind: string | undefined;
  totalBytes: number | undefined;
  availableBytes: number | undefined;
  usedRatio: number | undefined;
}

function usage(totalBytes: number, availableBytes: number | undefined): Usage | undefined {
  if (availableBytes === undefined || !(totalBytes > 0)) return undefined;
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  return { usedBytes, ratio: usedBytes / totalBytes };
}

export function osLabel(info: HostInfo): string {
  return [info.osName, info.osVersion].filter(Boolean).join(' ') || '-';
}

export function memoryUsage(info: HostInfo, status: HostStatus): Usage | undefined {
  return usage(Number(info.memoryTotalBytes), Number(status.memoryAvailableBytes));
}

/** Join disk capacity (host info) with availability (host status) by mount point. */
export function diskRows(info: HostInfo, status: HostStatus | undefined): DiskRow[] {
  const available = new Map(
    (status?.disks ?? []).map((disk) => [disk.mountPoint, Number(disk.availableBytes)]),
  );
  const rows: DiskRow[] = info.disks.map((disk) => {
    const totalBytes = Number(disk.totalBytes);
    const availableBytes = available.get(disk.mountPoint);
    available.delete(disk.mountPoint);
    return {
      mountPoint: disk.mountPoint,
      fileSystem: disk.fileSystem,
      kind: disk.kind,
      totalBytes,
      availableBytes,
      usedRatio: usage(totalBytes, availableBytes)?.ratio,
    };
  });
  for (const [mountPoint, availableBytes] of available) {
    rows.push({
      mountPoint,
      fileSystem: undefined,
      kind: undefined,
      totalBytes: undefined,
      availableBytes,
      usedRatio: undefined,
    });
  }
  return rows;
}

export function isHostStatusStale(status: HostStatus | undefined, lastHeartbeat: string | undefined): boolean {
  const updatedAt = parseTimestamp(status?.updatedAt);
  const heartbeat = parseTimestamp(lastHeartbeat);
  if (updatedAt === undefined || heartbeat === undefined) return false;
  return heartbeat - updatedAt > HOST_STATUS_STALE_THRESHOLD_MS;
}

/** Show the load average with its share of the logical CPUs when the CPU count is known. */
export function formatLoadAverage(loadAverage: number, cpuCores: number): string {
  const value = loadAverage.toFixed(2);
  return cpuCores > 0 ? `${value} (${formatPercent(loadAverage / cpuCores)})` : value;
}

export function sortedLabels(labels: Record<string, string>): [string, string][] {
  return Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
}
