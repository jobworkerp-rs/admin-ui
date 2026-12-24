import { describe, expect, it } from 'vitest';
import { decodeProtoToObject } from '@/lib/proto-utils';
import { QueueType } from '@/lib/grpc/jobworkerp/data/common';
import { WorkerData } from '@/lib/grpc/jobworkerp/data/worker';
import { canRunSession, sessionRequest } from './session-request';

const ARGS_PROTO = `
syntax = "proto3";
message SessionArgs {
  string command = 1;
  optional uint32 tty_rows = 7;
  optional uint32 tty_cols = 8;
}`;

const request = (keepRunning: boolean, args: Record<string, unknown> = { command: 'sh' }) =>
  sessionRequest(
    { workerId: '3', argsProto: ARGS_PROTO, args, keepRunning },
    { rows: 30, cols: 100 },
  );

describe('sessionRequest', () => {
  it('starts the session in the size of the terminal', () => {
    const { jobRequest } = request(false, { command: 'sh', ttyRows: 1, ttyCols: 1 });
    expect(jobRequest).toMatchObject({ workerId: { value: '3' }, using: 'run_with_client' });
    expect(decodeProtoToObject(jobRequest!.args, ARGS_PROTO)).toMatchObject({
      command: 'sh',
      ttyRows: 30,
      ttyCols: 100,
    });
  });

  it('cancels an abandoned job unless it is told to keep running', () => {
    expect(request(false)).toMatchObject({
      disconnectTimeoutMs: '300000',
      outputRetentionMs: '600000',
    });
    expect(request(true)).toMatchObject({
      disconnectTimeoutMs: undefined,
      outputRetentionMs: undefined,
    });
  });

  it('rejects arguments of the wrong type', () => {
    expect(() => request(false, { command: 1 })).toThrow('Invalid arguments');
  });
});

describe('canRunSession', () => {
  it.each([
    ['any other worker', {}, true],
    ['a periodic worker', { periodicInterval: 1000 }, false],
    ['a worker with its queue only in the DB', { queueType: QueueType.DB_ONLY }, false],
  ])('%s: %o', (_, data, usable) => {
    expect(canRunSession({ id: undefined, data: WorkerData.create(data) })).toBe(usable);
  });
});
