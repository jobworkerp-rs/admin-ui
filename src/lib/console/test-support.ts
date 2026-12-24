import type { ResultOutputItem } from '@/lib/grpc/jobworkerp/data/common';
import type { SendFeedRequest } from '@/lib/grpc/jobworkerp/service/job_feed';
import type { FeedApi, SendOutcome } from './feed-api';

/** A stream that the test feeds item by item. */
export class FakeStream implements AsyncIterable<ResultOutputItem> {
  private readonly events: (ResultOutputItem | Error | 'close')[] = [];
  private wake: (() => void) | undefined;
  private readonly signal: AbortSignal;

  constructor(signal: AbortSignal) {
    this.signal = signal;
    signal.addEventListener('abort', () => this.wake?.());
  }

  push(event: ResultOutputItem | Error | 'close') {
    this.events.push(event);
    this.wake?.();
  }

  get aborted() {
    return this.signal.aborted;
  }

  async *[Symbol.asyncIterator]() {
    while (true) {
      if (this.signal.aborted) throw new DOMException('aborted', 'AbortError');
      const event = this.events.shift();
      if (event === undefined) {
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
      } else if (event === 'close') {
        return;
      } else if (event instanceof Error) {
        throw event;
      } else {
        yield event;
      }
    }
  }
}

export class FakeApi implements FeedApi {
  readonly sent: SendFeedRequest[] = [];
  readonly streams: FakeStream[] = [];
  readonly listenedAfter: number[] = [];
  readonly terminated: string[] = [];
  announceJobId: (jobId: string) => void = () => {};
  /** Answers in order; everything else is accepted. */
  answers: (SendOutcome | Promise<SendOutcome>)[] = [];

  enqueue(_request: unknown, signal: AbortSignal, onJobId: (jobId: string) => void) {
    this.announceJobId = onJobId;
    return this.open(signal);
  }

  listen(_jobId: string, afterSeq: number, signal: AbortSignal, onOpen: () => void) {
    this.listenedAfter.push(afterSeq);
    onOpen();
    return this.open(signal);
  }

  async send(request: SendFeedRequest): Promise<SendOutcome> {
    this.sent.push(request);
    return this.answers.shift() ?? { kind: 'accepted' };
  }

  async terminate(jobId: string) {
    this.terminated.push(jobId);
  }

  get stream(): FakeStream {
    return this.streams.at(-1)!;
  }

  private open(signal: AbortSignal) {
    const stream = new FakeStream(signal);
    this.streams.push(stream);
    return stream;
  }
}

/** The encoded result of a session: field 1 is the output, whose field 2 is the data. */
export function outputItem(seq: number, text: string): ResultOutputItem {
  const data = new TextEncoder().encode(text);
  return {
    seq: String(seq),
    data: Uint8Array.from([0x0a, data.length + 2, 0x12, data.length, ...data]),
  };
}

export function exitItem(seq: number, exitCode: number): ResultOutputItem {
  return { seq: String(seq), data: Uint8Array.from([0x12, 2, 0x08, exitCode]) };
}
