import { expect, test } from '@playwright/test';
import { routeGrpc, routeGrpcStream } from './mock-grpc';
import { WorkerInstance } from '../../src/lib/grpc/jobworkerp/data/worker_instance';
import {
  CountInstanceResponse,
  FindInstanceChannelListResponse,
} from '../../src/lib/grpc/jobworkerp/service/worker_instance';

test.use({ viewport: { width: 768, height: 720 } });

const GIB = 1024 ** 3;

test('shows worker instances from WorkerInstanceService', async ({ page }) => {
  await routeGrpc(
    page,
    'jobworkerp.service.WorkerInstanceService',
    'Count',
    { total: '1', active: '1' },
    CountInstanceResponse,
  );
  await routeGrpc(
    page,
    'jobworkerp.service.WorkerInstanceService',
    'FindChannelList',
    {
      channels: [{ name: '[default]', totalConcurrency: 4, activeInstances: 1, workerCount: '1' }],
    },
    FindInstanceChannelListResponse,
  );
  await routeGrpcStream(
    page,
    'jobworkerp.service.WorkerInstanceService',
    'FindList',
    [{
      id: { value: '101' },
      data: {
        ipAddress: '192.0.2.10',
        hostname: 'worker-host-with-a-long-name-that-must-wrap-within-the-available-width',
        registeredAt: '1700000000000',
        lastHeartbeat: '1700000005000',
        rdbStatusIndexRecoveryVersion: 1,
        channels: [
          { name: '', concurrency: 4 },
          { name: 'very-long-channel-name-that-must-wrap-within-the-available-width', concurrency: 2 },
        ],
        hostInfo: {
          osName: 'Ubuntu',
          osVersion: '24.04',
          kernelVersion: '6.8.0-31-generic',
          arch: 'x86_64',
          cpuModel: 'AMD Ryzen 9 7950X',
          cpuCores: 8,
          memoryTotalBytes: String(16 * GIB),
          gpus: [{ name: 'NVIDIA GeForce RTX 4090', memoryTotalBytes: String(24 * GIB) }],
          disks: [{ mountPoint: '/data', fileSystem: 'btrfs', kind: 'hdd', totalBytes: String(400 * GIB) }],
          runUser: 'worker',
          runAsRoot: false,
          labels: { 'very-long-label-key-that-must-wrap': 'very-long-label-value-that-must-wrap-within-the-cell' },
        },
        hostStatus: {
          memoryAvailableBytes: String(4 * GIB),
          loadAverage1m: 2,
          disks: [{ mountPoint: '/data', availableBytes: String(100 * GIB) }],
          runningJobs: 3,
          updatedAt: '1700000004800',
        },
      },
    }],
    WorkerInstance,
  );

  await page.goto('/worker-instances');

  await expect(page.getByRole('heading', { name: 'Worker Instances' })).toBeVisible();
  await expect(page.getByText('worker-host-with-a-long-name-that-must-wrap-within-the-available-width')).toBeVisible();
  await expect(page.getByText('1 / 1')).toBeVisible();
  await expect(page.getByText('Participating')).toBeVisible();
  const summaryCard = page.locator('[data-slot="card"]').filter({ hasText: 'Active / total registered instances' });
  const channelCapacityCard = page.locator('[data-slot="card"]').filter({ hasText: 'Channel Capacity' });
  const [summaryBox, channelCapacityBox] = await Promise.all([summaryCard.boundingBox(), channelCapacityCard.boundingBox()]);
  expect(summaryBox).not.toBeNull();
  expect(channelCapacityBox).not.toBeNull();
  expect(channelCapacityBox!.y).toBeGreaterThan(summaryBox!.y);
  const hasNoHorizontalOverflow = await page
    .locator('[data-slot="table-container"]')
    .evaluate((element) => element.scrollWidth <= element.clientWidth);
  expect(hasNoHorizontalOverflow).toBe(true);
  await expect(page.getByText('Mem 75% · Load 2.00 (25%) · Jobs 3')).toBeVisible();

  await page.getByRole('button', { name: 'Details' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Host Details')).toBeVisible();
  await expect(sheet.getByText('NVIDIA GeForce RTX 4090')).toBeVisible();
  const dataDisk = sheet.getByRole('row').filter({ hasText: '/data' });
  await expect(dataDisk).toContainText('400.0 GiB');
  await expect(dataDisk).toContainText('75%');

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});
