import { QueueType, RunnerType } from '@/lib/grpc/jobworkerp/data/common';
import type { Worker } from '@/lib/grpc/jobworkerp/data/worker';
import { EnqueueWithFeedRequest } from '@/lib/grpc/jobworkerp/service/job_feed';
import { JobRequest } from '@/lib/grpc/jobworkerp/service/job';
import { encodeObjectToProto } from '@/lib/proto-utils';
import type { TerminalSize } from './input-sender';

/** The method of the runners that starts a process on a terminal. */
export const SESSION_METHOD = 'run_with_client';

export const SESSION_RUNNERS = [RunnerType.COMMAND, RunnerType.DOCKER, RunnerType.SANDBOX];

/** The server rejects a session on any other worker of these runners. */
export function canRunSession({ data }: Worker): boolean {
  return !!data && !data.periodicInterval && data.queueType !== QueueType.DB_ONLY;
}

export const DISCONNECT_TIMEOUT_MS = 5 * 60 * 1000;
const OUTPUT_RETENTION_MS = 10 * 60 * 1000;

export interface StartValues {
  workerId: string;
  argsProto: string;
  args: Record<string, unknown>;
  /** Whether the job goes on, however long nobody watches it. */
  keepRunning: boolean;
}

export function sessionRequest(values: StartValues, size: TerminalSize): EnqueueWithFeedRequest {
  const args = encodeObjectToProto(
    { ...values.args, ttyRows: size.rows, ttyCols: size.cols },
    values.argsProto,
  );
  return EnqueueWithFeedRequest.create({
    jobRequest: JobRequest.create({
      workerId: { value: values.workerId },
      args,
      using: SESSION_METHOD,
    }),
    ...(!values.keepRunning && {
      disconnectTimeoutMs: String(DISCONNECT_TIMEOUT_MS),
      outputRetentionMs: String(OUTPUT_RETENTION_MS),
    }),
  });
}
