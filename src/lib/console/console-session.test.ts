import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError, Status } from 'nice-grpc-web';
import { StreamErrorCode } from '@/lib/grpc/jobworkerp/data/common';
import { ConsoleSession, type ConsoleState } from './console-session';
import { clearSession, loadSession } from './saved-session';
import { FakeApi, exitItem, outputItem } from './test-support';

const REQUEST = {} as Parameters<typeof ConsoleSession.start>[2];
const error = (code: Status) => new ClientError('/test', code, Status[code]);

describe('ConsoleSession', () => {
  let api: FakeApi;
  let session: ConsoleSession;
  let state: ConsoleState;
  let shown: [string, boolean][];
  let screenReady: Promise<void> | undefined;
  const screen = {
    size: () => ({ rows: 24, cols: 80 }),
    write: async (bytes: Uint8Array, replay: boolean) => {
      shown.push([new TextDecoder().decode(bytes), replay]);
      await screenReady;
    },
    reset: vi.fn(),
  };
  const onChange = (changed: ConsoleState) => {
    state = changed;
  };
  const settle = () => vi.advanceTimersByTimeAsync(60_000);

  function start() {
    session = ConsoleSession.start(api, screen, REQUEST, onChange);
    api.announceJobId('7');
  }

  beforeEach(() => {
    vi.useFakeTimers();
    screen.reset.mockClear();
    api = new FakeApi();
    shown = [];
    screenReady = undefined;
  });
  afterEach(() => {
    session.dispose();
    clearSession();
    vi.useRealTimers();
  });

  it('shows the output and how the process ended', async () => {
    start();
    expect(state).toMatchObject({ phase: 'connected', jobId: '7' });
    api.stream.push(outputItem(1, '$ '));
    await settle();
    expect(loadSession()).toEqual({ jobId: '7', lastSeq: 1 });
    api.stream.push(exitItem(2, 3));
    api.stream.push({ seq: '3', end: { metadata: {}, error: undefined } });
    await settle();
    expect(shown).toEqual([['$ ', false]]);
    expect(state).toMatchObject({ phase: 'ended', exitCode: 3, error: undefined, missing: 0 });
    expect(loadSession()).toBeUndefined();
  });

  it.each([
    ['an error', error(Status.UNAVAILABLE)],
    ['a stream closed without the End', 'close' as const],
  ])('continues after the last output on %s', async (_, disconnection) => {
    start();
    api.stream.push(outputItem(1, 'a'));
    api.stream.push(disconnection);
    await vi.advanceTimersByTimeAsync(0);
    expect(state.phase).toBe('reconnecting');
    await settle();
    expect(state.phase).toBe('connected');
    expect(api.listenedAfter).toEqual([1]);
    api.stream.push(outputItem(1, 'a'));
    api.stream.push(outputItem(2, 'b'));
    await settle();
    expect(shown.map(([text]) => text)).toEqual(['a', 'b']);
    expect(state.missing).toBe(0);
  });

  it('waits longer after every failed attempt', async () => {
    start();
    const attempts: number[] = [];
    for (const advance of [500, 1_000, 2_000]) {
      api.stream.push(error(Status.UNAVAILABLE));
      await vi.advanceTimersByTimeAsync(advance - 1);
      attempts.push(api.listenedAfter.length);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(attempts).toEqual([0, 1, 2]);
  });

  it('counts dropped output and has the screen drawn again', async () => {
    start();
    await settle();
    api.stream.push(outputItem(1, 'a'));
    api.stream.push(outputItem(4, 'd'));
    // An item without readable content was dropped too.
    api.stream.push({ seq: '5' });
    await settle();
    expect(state.missing).toBe(3);
    expect(api.sent.map((request) => request.resize?.rows)).toEqual([24, 23, 24, 23, 24]);
  });

  it('replays the kept output after a reload without answering its queries', async () => {
    session = ConsoleSession.attach(api, screen, '7', 2, onChange);
    expect(api.listenedAfter).toEqual([0]);
    expect(screen.reset).toHaveBeenCalledOnce();
    api.stream.push(outputItem(1, 'a'));
    await settle();
    expect(loadSession()).toEqual({ jobId: '7', lastSeq: 2 });
    api.stream.push(outputItem(2, 'b'));
    api.stream.push(outputItem(3, 'c'));
    await settle();
    expect(shown).toEqual([['a', true], ['b', true], ['c', false]]);
  });

  it('takes no more output than the screen can show', async () => {
    let ready!: () => void;
    screenReady = new Promise((resolve) => (ready = resolve));
    start();
    api.stream.push(outputItem(1, 'a'));
    api.stream.push(outputItem(2, 'b'));
    await settle();
    expect(shown.map(([text]) => text)).toEqual(['a']);
    ready();
    await settle();
    expect(shown.map(([text]) => text)).toEqual(['a', 'b']);
  });

  it('keeps refused input until the user connects again', async () => {
    api.answers = [{ kind: 'rejected', message: 'no token' }];
    start();
    await settle();
    expect(state).toMatchObject({ phase: 'connected', error: 'no token', inputRefused: true });
    session.reconnect();
    await settle();
    expect(state).toMatchObject({ phase: 'connected', error: undefined, inputRefused: false });
    expect(api.sent).toHaveLength(2);
  });

  it('tells how a job failed', async () => {
    start();
    const failure = {
      code: StreamErrorCode.STREAM_ERROR_CODE_CANCELLED,
      message: 'cancelled',
      origin: 'WORKER',
      problem: undefined,
    };
    api.stream.push({ seq: '1', end: { metadata: {}, error: failure } });
    await settle();
    expect(state).toMatchObject({ phase: 'ended', error: 'cancelled' });
  });

  it('gives up when the output is no longer kept', async () => {
    start();
    api.stream.push('close');
    await settle();
    api.stream.push(error(Status.NOT_FOUND));
    await settle();
    expect(state.phase).toBe('lost');
    expect(api.listenedAfter).toHaveLength(1);
    expect(loadSession()).toBeUndefined();
  });

  it('does not enqueue again when the job could not be started', async () => {
    session = ConsoleSession.start(api, screen, REQUEST, onChange);
    api.stream.push(error(Status.UNAVAILABLE));
    await settle();
    expect(state).toMatchObject({ phase: 'failed', error: 'UNAVAILABLE' });
    expect(api.streams).toHaveLength(1);
  });

  it('looks for the job when an error carries its ID', async () => {
    start();
    api.stream.push(error(Status.UNKNOWN));
    await settle();
    expect(api.listenedAfter).toEqual([0]);
  });

  it('waits for the user when the token is refused', async () => {
    start();
    api.stream.push(error(Status.UNAUTHENTICATED));
    await settle();
    expect(state).toMatchObject({ phase: 'detached', error: 'UNAUTHENTICATED' });
    expect(api.listenedAfter).toHaveLength(0);
    session.reconnect();
    expect(state).toMatchObject({ phase: 'connected', error: undefined });
  });

  it('leaves the job running on detach and continues on request', async () => {
    start();
    api.stream.push(outputItem(1, 'a'));
    await settle();
    session.detach();
    await settle();
    expect(state.phase).toBe('detached');
    expect(api.streams[0].aborted).toBe(true);
    expect(api.listenedAfter).toHaveLength(0);
    expect(api.terminated).toHaveLength(0);
    expect(loadSession()).toEqual({ jobId: '7', lastSeq: 1 });
    session.reconnect();
    await settle();
    expect(api.listenedAfter).toEqual([1]);
  });

  it('replaces a connection that may be dead when the network is back', async () => {
    start();
    session.handleOnline();
    await settle();
    expect(api.streams[0].aborted).toBe(true);
    expect(api.listenedAfter).toEqual([0]);
    expect(state.phase).toBe('connected');
    session.detach();
    session.handleOnline();
    await settle();
    expect(state.phase).toBe('detached');
  });

  it('receives how a detached job ends after terminating it', async () => {
    start();
    session.detach();
    await session.terminate();
    expect(api.terminated).toEqual(['7']);
    expect(api.listenedAfter).toEqual([0]);
  });
});
