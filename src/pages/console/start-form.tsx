import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DynamicProtoForm } from '@/components/dynamic-proto/dynamic-proto-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useRunner } from '@/hooks/use-runners';
import { useWorkers } from '@/hooks/use-workers';
import {
  DISCONNECT_TIMEOUT_MS,
  SESSION_METHOD,
  SESSION_RUNNERS,
  type StartValues,
  canRunSession,
} from '@/lib/console/session-request';

interface StartFormProps {
  onStart: (values: StartValues) => void;
  onAttach: (jobId: string) => void;
}

export function StartForm({ onStart, onAttach }: StartFormProps) {
  const { t } = useTranslation();
  const [workerId, setWorkerId] = useState('');
  const [args, setArgs] = useState<Record<string, unknown>>({});
  const [keepRunning, setKeepRunning] = useState(false);
  const [jobId, setJobId] = useState('');

  const { data: workers } = useWorkers({ runnerIds: [], runnerTypes: SESSION_RUNNERS });
  const usable = workers?.filter(canRunSession) ?? [];
  const runnerId = usable.find((worker) => worker.id?.value === workerId)?.data?.runnerId?.value;
  const { data: runner } = useRunner(runnerId);
  const argsProto = runner?.data?.methodProtoMap?.schemas[SESSION_METHOD]?.argsProto;

  const handleAttach = (event: React.FormEvent) => {
    event.preventDefault();
    onAttach(jobId.trim());
  };

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="space-y-4 md:col-span-2">
        <div className="space-y-2">
          <Label htmlFor="console-worker">{t('console.worker')}</Label>
          <Select
            value={workerId}
            onValueChange={(value) => {
              setWorkerId(value);
              setArgs({});
            }}
          >
            <SelectTrigger id="console-worker">
              <SelectValue placeholder={t('console.select_worker')} />
            </SelectTrigger>
            <SelectContent>
              {usable.map((worker) => (
                <SelectItem key={worker.id!.value} value={worker.id!.value}>
                  {worker.data!.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {workers && usable.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('console.no_workers')}</p>
          )}
        </div>
        {runner && !argsProto && (
          <p className="text-sm text-destructive">{t('console.unsupported_runner')}</p>
        )}
        {argsProto && (
          <div className="space-y-2 rounded-md border p-4">
            <p className="text-sm text-muted-foreground">{t('console.args_hint')}</p>
            <DynamicProtoForm protoDefinition={argsProto} value={args} onChange={setArgs} />
          </div>
        )}
        <div className="flex items-start gap-2">
          <Checkbox
            id="console-keep-running"
            checked={keepRunning}
            onCheckedChange={(checked) => setKeepRunning(checked === true)}
          />
          <div className="space-y-1">
            <Label htmlFor="console-keep-running">{t('console.keep_running')}</Label>
            <p className="text-sm text-muted-foreground">
              {keepRunning
                ? t('console.keep_running_on')
                : t('console.keep_running_off', { minutes: DISCONNECT_TIMEOUT_MS / 60_000 })}
            </p>
          </div>
        </div>
        <Button
          disabled={!argsProto}
          onClick={() => argsProto && onStart({ workerId, argsProto, args, keepRunning })}
        >
          {t('console.start')}
        </Button>
      </div>
      <form onSubmit={handleAttach} className="space-y-2">
        <Label htmlFor="console-job-id">{t('console.attach_job')}</Label>
        <Input
          id="console-job-id"
          inputMode="numeric"
          pattern="[0-9]+"
          required
          value={jobId}
          onChange={(event) => setJobId(event.target.value)}
        />
        <Button type="submit" variant="outline">
          {t('console.attach')}
        </Button>
      </form>
    </div>
  );
}
