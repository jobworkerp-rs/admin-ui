import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConsoleTerminal } from '@/components/console/console-terminal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import {
  ConsoleSession,
  type ConsoleScreen,
  type ConsoleState,
  isOver,
} from '@/lib/console/console-session';
import { grpcFeedApi } from '@/lib/console/feed-api';
import { loadSession } from '@/lib/console/saved-session';
import { type StartValues, sessionRequest } from '@/lib/console/session-request';
import { StartForm } from './start-form';

export default function Console() {
  const { t } = useTranslation();
  const screen = useRef<ConsoleScreen | null>(null);
  const session = useRef<ConsoleSession | null>(null);
  const [state, setState] = useState<ConsoleState | null>(null);

  useEffect(() => {
    const handleOnline = () => session.current?.handleOnline();
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const attach = (jobId: string, shownUntil: number) => {
    session.current?.dispose();
    session.current = ConsoleSession.attach(
      grpcFeedApi,
      screen.current!,
      jobId,
      shownUntil,
      setState,
    );
  };

  const handleOpen = (opened: ConsoleScreen) => {
    screen.current = opened;
    const saved = loadSession();
    if (saved) attach(saved.jobId, saved.lastSeq);
    return () => {
      session.current?.dispose();
      session.current = null;
    };
  };

  const handleStart = (values: StartValues) => {
    try {
      const request = sessionRequest(values, screen.current!.size());
      session.current?.dispose();
      session.current = ConsoleSession.start(grpcFeedApi, screen.current!, request, setState);
    } catch (error) {
      toast({ variant: 'destructive', title: t('console.invalid_args'), description: String(error) });
    }
  };

  const handleTerminate = () => {
    if (!confirm(t('console.terminate_confirm'))) return;
    session.current?.terminate().catch((error: unknown) => {
      toast({
        variant: 'destructive',
        title: t('console.terminate_failed'),
        description: String(error),
      });
    });
  };

  const handleLeave = () => {
    session.current?.leave();
    session.current = null;
    setState(null);
  };

  const over = !state || isOver(state.phase);
  const receiving = state?.phase === 'connected' || state?.phase === 'reconnecting';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('common.console')}</h2>
        <p className="text-muted-foreground">{t('console.description')}</p>
      </div>
      {/* Stays mounted, so that the same command can be started again. */}
      <Card hidden={!over}>
        <CardContent className="pt-6">
          <StartForm onStart={handleStart} onAttach={(jobId) => attach(jobId, 0)} />
        </CardContent>
      </Card>
      {state && (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <Badge variant={state.phase === 'connected' ? 'default' : 'secondary'}>
            {t(`console.phase.${state.phase}`)}
          </Badge>
          {state.jobId && (
            <span className="text-sm text-muted-foreground">
              {t('console.job_id', { id: state.jobId })}
            </span>
          )}
          {state.exitCode !== undefined && (
            <span className="text-sm">{t('console.exit_code', { code: state.exitCode })}</span>
          )}
          {!over && state.inputClosed && (
            <span className="text-sm">{t('console.input_closed')}</span>
          )}
          <div className="ml-auto flex gap-2">
            {receiving && (
              <Button variant="outline" size="sm" onClick={() => session.current?.detach()}>
                {t('console.disconnect')}
              </Button>
            )}
            {!over && (state.phase === 'detached' || state.inputRefused) && (
              <Button size="sm" onClick={() => session.current?.reconnect()}>
                {t('console.reconnect')}
              </Button>
            )}
            {state.phase === 'detached' && (
              <Button variant="outline" size="sm" onClick={handleLeave}>
                {t('console.leave')}
              </Button>
            )}
            {!over && state.jobId && (
              <Button variant="destructive" size="sm" onClick={handleTerminate}>
                {t('console.terminate')}
              </Button>
            )}
          </div>
        </div>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {!!state?.missing && (
        <p className="text-sm text-amber-600">{t('console.missing', { count: state.missing })}</p>
      )}
      {!!state?.unconfirmed.length && (
        <div className="text-sm text-amber-600">
          <p>{t('console.unconfirmed')}</p>
          <ul className="list-disc pl-6 font-mono">
            {state.unconfirmed.map((text, index) => (
              <li key={index} className="break-all">
                {/* Makes control characters visible. */}
                {JSON.stringify(text)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="relative h-[60vh] min-h-64 rounded-md bg-black">
        {/* Out of the flow: its content must not keep the page from getting narrower. */}
        <div className="absolute inset-2 overflow-hidden">
          <ConsoleTerminal
            onOpen={handleOpen}
            onInput={(bytes) => session.current?.write(bytes)}
            onResize={(size) => session.current?.resize(size)}
          />
        </div>
      </div>
    </div>
  );
}
