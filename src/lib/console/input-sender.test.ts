import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SendOutcome } from './feed-api';
import { InputSender, MAX_DATA_BYTES } from './input-sender';
import { FakeApi } from './test-support';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data?: Uint8Array) => data && new TextDecoder().decode(data);

describe('InputSender', () => {
  let api: FakeApi;
  let sender: InputSender;
  const events = { onClosed: vi.fn(), onUnconfirmed: vi.fn(), onRejected: vi.fn() };
  const settle = () => vi.advanceTimersByTimeAsync(60_000);
  const sent = () => api.sent.map((request) => [request.seq, text(request.data) ?? request.resize]);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    api = new FakeApi();
    sender = new InputSender(api, '7', events);
  });
  afterEach(() => {
    sender.stop();
    vi.useRealTimers();
  });

  it('sends one request at a time and joins what was typed meanwhile', async () => {
    let answer!: (outcome: SendOutcome) => void;
    api.answers = [new Promise((resolve) => (answer = resolve))];
    for (const key of 'abc') sender.write(bytes(key));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent()).toEqual([['1', 'a']]);
    answer({ kind: 'accepted' });
    await settle();
    expect(sent()).toEqual([['1', 'a'], ['2', 'bc']]);
    expect(api.sent[0].writerId).toBe(api.sent[1].writerId);
    expect(api.sent[0].jobId?.value).toBe('7');
  });

  it('splits input that is too large for one request', async () => {
    sender.write(new Uint8Array(MAX_DATA_BYTES * 2 + 1));
    await settle();
    expect(api.sent.map((request) => request.data?.length)).toEqual([
      MAX_DATA_BYTES,
      MAX_DATA_BYTES,
      1,
    ]);
  });

  it.each<SendOutcome>([{ kind: 'unanswered' }, { kind: 'busy' }])(
    'repeats a request that was not accepted ($kind) with the same number',
    async (outcome) => {
      api.answers = [outcome, outcome];
      sender.write(bytes('a'));
      await settle();
      sender.write(bytes('b'));
      await settle();
      expect(sent()).toEqual([['1', 'a'], ['1', 'a'], ['1', 'a'], ['2', 'b']]);
    },
  );

  it('continues after the number the server knows when input is missing', async () => {
    api.answers = [{ kind: 'accepted' }, { kind: 'accepted' }, { kind: 'gap', lastSeq: 1 }];
    for (const key of 'abc') {
      sender.write(bytes(key));
      await settle();
    }
    expect(sent()).toEqual([['1', 'a'], ['2', 'b'], ['3', 'c'], ['2', 'c']]);
  });

  it('shows input that may have been entered instead of entering it twice', async () => {
    api.answers = [{ kind: 'unanswered' }, { kind: 'unknown-writer' }];
    sender.write(bytes('rm x\r'));
    sender.resize({ rows: 1, cols: 2 });
    await settle();
    expect(events.onUnconfirmed).toHaveBeenCalledExactlyOnceWith(bytes('rm x\r'));
    expect(sent()).toEqual([['1', 'rm x\r'], ['1', 'rm x\r'], ['1', { rows: 1, cols: 2 }]]);
    expect(api.sent[2].writerId).not.toBe(api.sent[0].writerId);
  });

  it('sends input again that the server refused for its unknown writer', async () => {
    api.answers = [{ kind: 'accepted' }, { kind: 'unknown-writer' }];
    sender.write(bytes('a'));
    await settle();
    sender.write(bytes('b'));
    await settle();
    expect(sent()).toEqual([['1', 'a'], ['2', 'b'], ['1', 'b']]);
    expect(events.onUnconfirmed).not.toHaveBeenCalled();
  });

  it('sends only the newest of several sizes, in the order of the input', async () => {
    sender.write(bytes('a'));
    sender.resize({ rows: 10, cols: 10 });
    sender.resize({ rows: 20, cols: 20 });
    sender.write(bytes('b'));
    await settle();
    expect(sent()).toEqual([['1', 'a'], ['2', { rows: 20, cols: 20 }], ['3', 'b']]);
  });

  it('changes the size for a moment to have the screen drawn again', async () => {
    sender.redraw({ rows: 24, cols: 80 });
    await settle();
    sender.redraw({ rows: 1, cols: 80 });
    await settle();
    expect(api.sent.map((request) => request.resize?.rows)).toEqual([23, 24, 2, 1]);
  });

  it('does not queue another redraw while one is waiting', async () => {
    sender.write(bytes('a'));
    for (let i = 0; i < 3; i += 1) sender.redraw({ rows: 24, cols: 80 });
    await settle();
    expect(api.sent.map((request) => request.resize?.rows)).toEqual([undefined, 23, 24]);
  });

  it('stops when the job has ended', async () => {
    api.answers = [{ kind: 'closed' }];
    sender.write(bytes('a'));
    sender.resize({ rows: 1, cols: 1 });
    await settle();
    sender.write(bytes('b'));
    await settle();
    expect(api.sent).toHaveLength(1);
    expect(events.onClosed).toHaveBeenCalledOnce();
  });

  it('keeps refused input until it is told to go on', async () => {
    api.answers = [{ kind: 'rejected', message: 'no token' }];
    sender.write(bytes('a'));
    await settle();
    sender.write(bytes('b'));
    await settle();
    expect(events.onRejected).toHaveBeenCalledExactlyOnceWith('no token');
    expect(api.sent).toHaveLength(1);
    sender.resume();
    await settle();
    expect(sent().slice(1)).toEqual([['1', 'ab']]);
  });
});
