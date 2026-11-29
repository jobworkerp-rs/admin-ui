import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatBytes, formatPercent, formatTimestamp } from '@/lib/format';
import type { HostInfo, HostStatus, WorkerInstance } from '@/lib/grpc/jobworkerp/data/worker_instance';
import { diskRows, formatLoadAverage, isHostStatusStale, memoryUsage, osLabel, sortedLabels } from './host';

function instanceName(instance: WorkerInstance): string {
  return instance.data?.hostname ?? instance.data?.ipAddress ?? instance.id?.value ?? '-';
}

function LabelBadges({ labels }: { labels: HostInfo['labels'] }) {
  return sortedLabels(labels).map(([key, value]) => (
    <Badge key={key} variant="outline" className="break-all">{`${key}=${value}`}</Badge>
  ));
}

function StaleStatusBadge() {
  const { t } = useTranslation();
  const hint = t('worker_instances.stale_status_hint');
  // title alone is unreachable by keyboard, touch and screen readers.
  return (
    <Badge variant="secondary" title={hint}>
      {t('worker_instances.stale_status')}
      <span className="sr-only">{` ${hint}`}</span>
    </Badge>
  );
}

export function HostSummary({ instance, onShowDetails }: { instance: WorkerInstance; onShowDetails: () => void }) {
  const { t } = useTranslation();
  const info = instance.data?.hostInfo;
  if (!info) {
    return <span className="text-muted-foreground">{t('worker_instances.no_host_info')}</span>;
  }
  const status = instance.data?.hostStatus;
  const stale = isHostStatusStale(status, instance.data?.lastHeartbeat);

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="break-words">{`${osLabel(info)} · ${info.arch || '-'}`}</div>
      <div className="text-muted-foreground">
        {`${info.cpuCores ? t('worker_instances.cpu_cores', { count: info.cpuCores }) : '-'} · ${formatBytes(info.memoryTotalBytes)}`}
      </div>
      <div className="text-muted-foreground">
        {status
          ? t('worker_instances.status_summary', {
            memory: formatPercent(memoryUsage(info, status)?.ratio),
            load: formatLoadAverage(status.loadAverage1m, info.cpuCores),
            jobs: status.runningJobs,
          })
          : t('worker_instances.no_host_status')}
      </div>
      <div className="flex flex-wrap gap-1">
        {stale && <StaleStatusBadge />}
        {info.runAsRoot && <Badge variant="destructive">{t('worker_instances.root_badge')}</Badge>}
        <LabelBadges labels={info.labels} />
      </div>
      <Button
        variant="link"
        size="sm"
        className="h-auto p-0"
        aria-label={t('worker_instances.details_for', { name: instanceName(instance) })}
        onClick={onShowDetails}
      >
        {t('worker_instances.details')}
      </Button>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function DetailList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-1 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function SystemSection({ info }: { info: HostInfo }) {
  const { t } = useTranslation();
  return (
    <Section title={t('worker_instances.host_detail.system')}>
      <DetailList items={[
        [t('worker_instances.host_detail.os'), osLabel(info)],
        [t('worker_instances.host_detail.kernel'), info.kernelVersion || '-'],
        [t('worker_instances.host_detail.arch'), info.arch || '-'],
        [t('worker_instances.host_detail.cpu_model'), info.cpuModel || '-'],
        [t('worker_instances.host_detail.cpu_cores'), info.cpuCores || '-'],
        [t('worker_instances.host_detail.memory_total'), formatBytes(info.memoryTotalBytes)],
        [t('worker_instances.host_detail.run_user'), (
          <span className="flex flex-wrap items-center gap-2">
            <span>{info.runUser || '-'}</span>
            {info.runAsRoot && <Badge variant="destructive">{t('worker_instances.host_detail.runs_as_root')}</Badge>}
          </span>
        )],
      ]} />
    </Section>
  );
}

function StatusSection({ info, status, lastHeartbeat }: { info: HostInfo; status: HostStatus | undefined; lastHeartbeat: string | undefined }) {
  const { t } = useTranslation();
  const memory = status && memoryUsage(info, status);
  return (
    <Section title={t('worker_instances.host_detail.status')}>
      {!status ? <Empty>{t('worker_instances.no_host_status')}</Empty> : <DetailList items={[
        [t('worker_instances.host_detail.updated_at'), (
          <span className="flex flex-wrap items-center gap-2">
            <span>{formatTimestamp(status.updatedAt)}</span>
            {isHostStatusStale(status, lastHeartbeat) && <StaleStatusBadge />}
          </span>
        )],
        [t('worker_instances.host_detail.memory_usage'), memory
          ? `${formatBytes(memory.usedBytes)} / ${formatBytes(info.memoryTotalBytes)} (${formatPercent(memory.ratio)})`
          : '-'],
        [t('worker_instances.host_detail.load_average'), formatLoadAverage(status.loadAverage1m, info.cpuCores)],
        [t('worker_instances.host_detail.running_jobs'), status.runningJobs],
      ]} />}
    </Section>
  );
}

function GpuSection({ gpus }: { gpus: HostInfo['gpus'] }) {
  const { t } = useTranslation();
  return (
    <Section title={t('worker_instances.host_detail.gpus')}>
      {gpus.length === 0 ? <Empty>{t('worker_instances.host_detail.no_gpus')}</Empty> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('worker_instances.host_detail.gpu_name')}</TableHead>
              <TableHead className="text-right">{t('worker_instances.host_detail.gpu_memory')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {gpus.map((gpu, index) => (
              <TableRow key={`${index}-${gpu.name}`}>
                <TableCell className="whitespace-normal break-words">{gpu.name || '-'}</TableCell>
                <TableCell className="text-right">{formatBytes(gpu.memoryTotalBytes)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function DiskSection({ info, status }: { info: HostInfo; status: HostStatus | undefined }) {
  const { t } = useTranslation();
  const rows = diskRows(info, status);
  return (
    <Section title={t('worker_instances.host_detail.disks')}>
      {rows.length === 0 ? <Empty>{t('worker_instances.host_detail.no_disks')}</Empty> : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('worker_instances.host_detail.mount_point')}</TableHead>
              <TableHead>{t('worker_instances.host_detail.file_system')}</TableHead>
              <TableHead>{t('worker_instances.host_detail.kind')}</TableHead>
              <TableHead className="text-right">{t('worker_instances.host_detail.total')}</TableHead>
              <TableHead className="text-right">{t('worker_instances.host_detail.available')}</TableHead>
              <TableHead className="text-right">{t('worker_instances.host_detail.used')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((disk) => (
              <TableRow key={disk.mountPoint}>
                <TableCell className="whitespace-normal break-all font-mono">{disk.mountPoint}</TableCell>
                <TableCell>{disk.fileSystem || '-'}</TableCell>
                <TableCell>{disk.kind || '-'}</TableCell>
                <TableCell className="text-right">{formatBytes(disk.totalBytes)}</TableCell>
                <TableCell className="text-right">{formatBytes(disk.availableBytes)}</TableCell>
                <TableCell className="text-right">{formatPercent(disk.usedRatio)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function LabelSection({ labels }: { labels: HostInfo['labels'] }) {
  const { t } = useTranslation();
  return (
    <Section title={t('worker_instances.host_detail.labels')}>
      {Object.keys(labels).length === 0 ? <Empty>{t('worker_instances.host_detail.no_labels')}</Empty> : (
        <div className="flex flex-wrap gap-1"><LabelBadges labels={labels} /></div>
      )}
    </Section>
  );
}

export function HostDetailSheet({ instance, open, onOpenChange }: {
  instance: WorkerInstance | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  // Keep the last instance on screen so the sheet does not go blank while it animates closed
  // after the instance leaves the list.
  const [shownInstance, setShownInstance] = useState(instance);
  if (instance && instance !== shownInstance) {
    setShownInstance(instance);
  }
  const info = shownInstance?.data?.hostInfo;
  const status = shownInstance?.data?.hostStatus;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{t('worker_instances.host_detail.title')}</SheetTitle>
          <SheetDescription className="break-all">
            {shownInstance ? `${instanceName(shownInstance)} (${shownInstance.id?.value ?? '-'})` : '-'}
          </SheetDescription>
        </SheetHeader>
        {info && (
          <div className="space-y-6 px-4 pb-4">
            <SystemSection info={info} />
            <StatusSection info={info} status={status} lastHeartbeat={shownInstance?.data?.lastHeartbeat} />
            <GpuSection gpus={info.gpus} />
            <DiskSection info={info} status={status} />
            <LabelSection labels={info.labels} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
