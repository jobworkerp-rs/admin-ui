import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError, Status } from 'nice-grpc-web';
import WorkerInstanceList from './list';
import { workerInstanceClient } from '@/lib/client';
import { hostInstance } from './test-fixtures';

vi.mock('@/lib/client', () => ({
  workerInstanceClient: {
    count: vi.fn(),
    findChannelList: vi.fn(),
    findList: vi.fn(),
  },
}));

const activeInstance = {
  id: { value: '101' },
  data: {
    ipAddress: '192.0.2.10',
    hostname: 'active-host',
    registeredAt: '1700000000000',
    lastHeartbeat: '1700000005000',
    rdbStatusIndexRecoveryVersion: 1,
    channels: [{ name: '', concurrency: 4 }],
  },
};

const inactiveInstance = {
  id: { value: '102' },
  data: {
    ipAddress: '192.0.2.11',
    hostname: undefined,
    registeredAt: 'invalid',
    lastHeartbeat: '0',
    rdbStatusIndexRecoveryVersion: 0,
    channels: [{ name: 'batch', concurrency: 2 }],
  },
};

function mockOverview(instances: unknown[]) {
  vi.mocked(workerInstanceClient.count).mockResolvedValue({ total: String(instances.length), active: String(instances.length) });
  vi.mocked(workerInstanceClient.findChannelList).mockResolvedValue({ channels: [] });
  vi.mocked(workerInstanceClient.findList).mockImplementation(
    () => stream(instances) as ReturnType<typeof workerInstanceClient.findList>,
  );
}

async function* stream<T>(items: T[]) {
  for (const item of items) {
    yield item;
  }
}

async function openHostDetails() {
  fireEvent.click(await screen.findByRole('button', { name: 'Details for gpu-host' }));
  return within(await screen.findByRole('dialog'));
}

function clickRefresh() {
  // The open sheet hides the page from the accessibility tree; a background refetch does the same in practice.
  fireEvent.click(screen.getByRole('button', { name: 'Refresh', hidden: true }));
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <WorkerInstanceList />
      </BrowserRouter>
    </QueryClientProvider>,
  );
}

describe('WorkerInstanceList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows active instances by default and sends the default-channel value as an empty string', async () => {
    vi.mocked(workerInstanceClient.count).mockResolvedValue({ total: '2', active: '1' });
    vi.mocked(workerInstanceClient.findChannelList).mockResolvedValue({
      channels: [{ name: '[default]', totalConcurrency: 4, activeInstances: 1, workerCount: '1' }],
    });
    vi.mocked(workerInstanceClient.findList).mockImplementation(() => stream([activeInstance]));

    renderPage();

    await waitFor(() => expect(screen.getByText('active-host')).toBeInTheDocument());
    expect(screen.queryByText('192.0.2.11')).not.toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('combobox', { name: 'Channel' }));
    fireEvent.click(screen.getByRole('option', { name: '[default]' }));

    await waitFor(() => {
      expect(workerInstanceClient.findList).toHaveBeenLastCalledWith({
        activeOnly: true,
        channel: '',
      });
    });
  });

  it('derives inactive status from the active stream when inactive instances are included', async () => {
    vi.mocked(workerInstanceClient.count).mockResolvedValue({ total: '2', active: '1' });
    vi.mocked(workerInstanceClient.findChannelList).mockResolvedValue({ channels: [] });
    vi.mocked(workerInstanceClient.findList).mockImplementation((request) =>
      stream(request.activeOnly ? [activeInstance] : [activeInstance, inactiveInstance]),
    );

    renderPage();

    await waitFor(() => expect(screen.getByText('active-host')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include inactive instances' }));

    await waitFor(() => expect(screen.getByText('192.0.2.11')).toBeInTheDocument());
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByText('Not participating')).toBeInTheDocument();
    expect(screen.getAllByText('-').length).toBeGreaterThan(0);
  });

  it('summarizes the host of each instance in the list', async () => {
    mockOverview([hostInstance(), activeInstance]);

    renderPage();

    const row = within((await screen.findByText('gpu-host')).closest('tr')!);
    expect(row.getByText('Ubuntu 24.04 · x86_64')).toBeInTheDocument();
    expect(row.getByText('8 cores · 16.0 GiB')).toBeInTheDocument();
    expect(row.getByText('Mem 75% · Load 2.00 (25%) · Jobs 3')).toBeInTheDocument();
    expect(row.getByRole('button', { name: 'Details for gpu-host' })).toHaveTextContent('Details');

    const legacyRow = within(screen.getByText('active-host').closest('tr')!);
    expect(legacyRow.getByText('Host info not reported')).toBeInTheDocument();
    expect(legacyRow.queryByRole('button', { name: /Details/ })).not.toBeInTheDocument();
  });

  it('opens the host details of the chosen instance in a sheet', async () => {
    mockOverview([hostInstance()]);

    renderPage();

    const sheet = await openHostDetails();
    expect(sheet.getByText('Host Details')).toBeInTheDocument();
    expect(sheet.getByText('gpu-host (103)')).toBeInTheDocument();
    expect(sheet.getByText('AMD Ryzen 9 7950X')).toBeInTheDocument();
  });

  it('refreshes the open sheet with the latest host status', async () => {
    mockOverview([hostInstance()]);

    renderPage();

    expect((await openHostDetails()).getByText('2.00 (25%)')).toBeInTheDocument();

    mockOverview([hostInstance({ status: { loadAverage1m: 4 } })]);
    clickRefresh();

    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('4.00 (50%)')).toBeInTheDocument());
  });

  it('closes the sheet and opens it again from the list', async () => {
    mockOverview([hostInstance()]);

    renderPage();

    await openHostDetails();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect((await openHostDetails()).getByText('AMD Ryzen 9 7950X')).toBeInTheDocument();
  });

  it('closes the sheet when its instance leaves the list and keeps it closed when it comes back', async () => {
    mockOverview([hostInstance()]);

    renderPage();

    await openHostDetails();

    mockOverview([]);
    clickRefresh();
    await screen.findByText('No worker instances found.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    mockOverview([hostInstance()]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('gpu-host');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the sheet closed after recovering from a load error', async () => {
    mockOverview([hostInstance()]);

    renderPage();

    await openHostDetails();

    vi.mocked(workerInstanceClient.count).mockRejectedValue(
      new ClientError('/jobworkerp.service.WorkerInstanceService/Count', Status.INTERNAL, 'broken'),
    );
    clickRefresh();
    await screen.findByText('Failed to load worker instances.');

    mockOverview([hostInstance()]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('gpu-host');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a retry action after a non-retryable error', async () => {
    vi.mocked(workerInstanceClient.count).mockRejectedValue(
      new ClientError('/jobworkerp.service.WorkerInstanceService/Count', Status.INTERNAL, 'broken'),
    );
    vi.mocked(workerInstanceClient.findChannelList).mockResolvedValue({ channels: [] });
    vi.mocked(workerInstanceClient.findList).mockImplementation(() => stream([]));

    renderPage();

    await waitFor(() => expect(screen.getByText('Failed to load worker instances.')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(workerInstanceClient.count).toHaveBeenCalledTimes(2));
  });
});
