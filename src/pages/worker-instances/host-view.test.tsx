import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WorkerInstance } from '@/lib/grpc/jobworkerp/data/worker_instance';
import { HostDetailSheet, HostSummary } from './host-view';
import { hostInstance } from './test-fixtures';

const STALE_HINT = 'The last heartbeat could not collect the host status; this is an earlier value.';
const staleInstance = hostInstance({ status: { updatedAt: '1700000000000' } });

function renderSheet(instance: WorkerInstance) {
  render(<HostDetailSheet instance={instance} open onOpenChange={vi.fn()} />);
  return within(screen.getByRole('dialog'));
}

describe('HostSummary', () => {
  it('summarizes the host with its labels and a root warning', () => {
    render(<HostSummary instance={hostInstance()} onShowDetails={vi.fn()} />);

    expect(screen.getByText('Ubuntu 24.04 · x86_64')).toBeInTheDocument();
    expect(screen.getByText('8 cores · 16.0 GiB')).toBeInTheDocument();
    expect(screen.getByText('Mem 75% · Load 2.00 (25%) · Jobs 3')).toBeInTheDocument();
    expect(screen.getByText('role=gpu')).toBeInTheDocument();
    expect(screen.getByText('zone=home')).toBeInTheDocument();
    expect(screen.getByText('root')).toBeInTheDocument();
    expect(screen.queryByText('Previous value')).not.toBeInTheDocument();
  });

  it.each([
    [1, '1 core · 16.0 GiB'],
    [0, '- · 16.0 GiB'],
  ])('shows %s logical CPUs as %s', (cpuCores, expected) => {
    render(<HostSummary instance={hostInstance({ info: { cpuCores } })} onShowDetails={vi.fn()} />);
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it('says so until the first heartbeat reports a status', () => {
    render(<HostSummary instance={hostInstance({ status: null })} onShowDetails={vi.fn()} />);
    expect(screen.getByText('Ubuntu 24.04 · x86_64')).toBeInTheDocument();
    expect(screen.getByText('Status not reported yet')).toBeInTheDocument();
  });

  it('marks a status older than the last heartbeat and explains it to assistive technology', () => {
    render(<HostSummary instance={staleInstance} onShowDetails={vi.fn()} />);
    expect(screen.getByText('Previous value')).toHaveTextContent(STALE_HINT);
  });

  it('asks for the details of its instance', () => {
    const onShowDetails = vi.fn();
    render(<HostSummary instance={hostInstance()} onShowDetails={onShowDetails} />);

    fireEvent.click(screen.getByRole('button', { name: 'Details for gpu-host' }));

    expect(onShowDetails).toHaveBeenCalledOnce();
  });
});

describe('HostDetailSheet', () => {
  it('shows every host detail', () => {
    const sheet = renderSheet(hostInstance());

    expect(sheet.getByText('6.8.0-31-generic')).toBeInTheDocument();
    expect(sheet.getByText('AMD Ryzen 9 7950X')).toBeInTheDocument();
    expect(sheet.getByText('12.0 GiB / 16.0 GiB (75%)')).toBeInTheDocument();
    expect(sheet.getByText('2.00 (25%)')).toBeInTheDocument();
    expect(sheet.getByText(new Date(1700000029800).toLocaleString())).toBeInTheDocument();
    expect(sheet.getByText('NVIDIA GeForce RTX 4090')).toBeInTheDocument();
    expect(sheet.getByText('24.0 GiB')).toBeInTheDocument();
    expect(sheet.getByText('Integrated GPU')).toBeInTheDocument();

    const dataDisk = within(sheet.getByText('/data').closest('tr')!);
    expect(dataDisk.getByText('btrfs')).toBeInTheDocument();
    expect(dataDisk.getByText('hdd')).toBeInTheDocument();
    expect(dataDisk.getByText('400.0 GiB')).toBeInTheDocument();
    expect(dataDisk.getByText('100.0 GiB')).toBeInTheDocument();
    expect(dataDisk.getByText('75%')).toBeInTheDocument();

    expect(sheet.getByText('root')).toBeInTheDocument();
    expect(sheet.getByText('Runs as root')).toBeInTheDocument();
    expect(sheet.getByText('role=gpu')).toBeInTheDocument();
  });

  it('shows the host info without a status until the first heartbeat reports one', () => {
    const sheet = renderSheet(hostInstance({ status: null }));
    expect(sheet.getByText('Status not reported yet')).toBeInTheDocument();
    expect(sheet.getAllByText('100.0 GiB').length).toBeGreaterThan(0);
  });

  it('marks a stale status and explains it to assistive technology', () => {
    const sheet = renderSheet(staleInstance);
    expect(sheet.getByText('Previous value')).toHaveTextContent(STALE_HINT);
  });

  it('says so when the host reports no GPU, disk or label', () => {
    const sheet = renderSheet(hostInstance({ info: { gpus: [], disks: [], labels: {} }, status: { disks: [] } }));
    expect(sheet.getByText('No GPU found')).toBeInTheDocument();
    expect(sheet.getByText('No disk reported')).toBeInTheDocument();
    expect(sheet.getByText('No labels')).toBeInTheDocument();
  });

  it('keeps showing the last instance once the instance is gone', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<HostDetailSheet instance={hostInstance()} open onOpenChange={onOpenChange} />);

    rerender(<HostDetailSheet instance={undefined} open onOpenChange={onOpenChange} />);

    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText('gpu-host (103)')).toBeInTheDocument();
    expect(sheet.getByText('AMD Ryzen 9 7950X')).toBeInTheDocument();
  });

  it('renders nothing while closed', () => {
    render(<HostDetailSheet instance={hostInstance()} open={false} onOpenChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
