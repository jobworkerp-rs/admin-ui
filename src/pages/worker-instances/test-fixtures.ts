import type { HostInfo, HostStatus, WorkerInstance } from '@/lib/grpc/jobworkerp/data/worker_instance';

export const GIB = 1024 ** 3;

export function hostInfo(overrides: Partial<HostInfo> = {}): HostInfo {
  return {
    osName: 'Ubuntu',
    osVersion: '24.04',
    kernelVersion: '6.8.0-31-generic',
    arch: 'x86_64',
    cpuModel: 'AMD Ryzen 9 7950X',
    cpuCores: 8,
    memoryTotalBytes: String(16 * GIB),
    gpus: [
      { name: 'NVIDIA GeForce RTX 4090', memoryTotalBytes: String(24 * GIB) },
      { name: 'Integrated GPU', memoryTotalBytes: undefined },
    ],
    disks: [
      { mountPoint: '/', fileSystem: 'ext4', kind: 'ssd', totalBytes: String(100 * GIB) },
      { mountPoint: '/data', fileSystem: 'btrfs', kind: 'hdd', totalBytes: String(400 * GIB) },
    ],
    runUser: 'root',
    runAsRoot: true,
    labels: { zone: 'home', role: 'gpu' },
    ...overrides,
  };
}

export function hostStatus(overrides: Partial<HostStatus> = {}): HostStatus {
  return {
    memoryAvailableBytes: String(4 * GIB),
    loadAverage1m: 2,
    disks: [
      { mountPoint: '/', availableBytes: String(90 * GIB) },
      { mountPoint: '/data', availableBytes: String(100 * GIB) },
    ],
    runningJobs: 3,
    updatedAt: '1700000029800',
    ...overrides,
  };
}

/** A worker instance on "gpu-host" whose host info and status can be overridden. */
export function hostInstance(
  { info, status }: { info?: Partial<HostInfo>; status?: Partial<HostStatus> | null } = {},
): WorkerInstance {
  return {
    id: { value: '103' },
    data: {
      ipAddress: '192.0.2.12',
      hostname: 'gpu-host',
      registeredAt: '1700000000000',
      lastHeartbeat: '1700000030000',
      rdbStatusIndexRecoveryVersion: 0,
      channels: [{ name: 'gpu', concurrency: 1 }],
      hostInfo: hostInfo(info),
      hostStatus: status === null ? undefined : hostStatus(status),
    },
  };
}
