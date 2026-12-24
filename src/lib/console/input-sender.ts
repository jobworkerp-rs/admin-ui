import type { SendFeedRequest } from '@/lib/grpc/jobworkerp/service/job_feed';
import { Backoff } from './backoff';
import type { FeedApi } from './feed-api';

/** The server rejects more than this in one request. */
export const MAX_DATA_BYTES = 64 * 1024;

/** A request without an answer for this long is sent again. */
const ANSWER_TIMEOUT_MS = 15_000;

export interface TerminalSize {
  rows: number;
  cols: number;
}

type Content =
  | { kind: 'data'; bytes: Uint8Array }
  | { kind: 'resize'; size: TerminalSize };

export interface InputSenderEvents {
  /** The job or its input has ended; nothing is sent any more. */
  onClosed(): void;
  /** Input that may or may not have been entered. It is not sent again. */
  onUnconfirmed(bytes: Uint8Array): void;
  /** The server refused the input; sending stops until `resume`. */
  onRejected(message: string): void;
}

/** `crypto.randomUUID` is missing on pages served over plain HTTP. */
function newWriterId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const joined = new Uint8Array(a.length + b.length);
  joined.set(a);
  joined.set(b, a.length);
  return joined;
}

function requestContent(content: Content): Pick<SendFeedRequest, 'data' | 'resize'> {
  return content.kind === 'data' ? { data: content.bytes } : { resize: content.size };
}

/**
 * Sends the input of one job in order, one request at a time. What is typed
 * while a request is on its way goes into the next one.
 */
export class InputSender {
  private readonly api: FeedApi;
  private readonly jobId: string;
  private readonly events: InputSenderEvents;
  private readonly stopped = new AbortController();
  private readonly backoff = new Backoff();
  private writerId = newWriterId();
  private seq = 1;
  private queue: Content[] = [];
  private sending = false;
  private rejected = false;

  constructor(api: FeedApi, jobId: string, events: InputSenderEvents) {
    this.api = api;
    this.jobId = jobId;
    this.events = events;
  }

  write(bytes: Uint8Array) {
    let rest = bytes;
    const last = this.queue.at(-1);
    if (last?.kind === 'data') {
      const room = MAX_DATA_BYTES - last.bytes.length;
      last.bytes = concat(last.bytes, rest.subarray(0, room));
      rest = rest.subarray(room);
    }
    for (let from = 0; from < rest.length; from += MAX_DATA_BYTES) {
      this.queue.push({ kind: 'data', bytes: rest.slice(from, from + MAX_DATA_BYTES) });
    }
    this.start();
  }

  resize(size: TerminalSize) {
    const last = this.queue.at(-1);
    if (last?.kind === 'resize') {
      last.size = size;
    } else {
      this.queue.push({ kind: 'resize', size });
    }
    this.start();
  }

  /** Makes a full-screen program draw again: it only does so when the size changes. */
  redraw(size: TerminalSize) {
    // Two sizes in a row are only there for a redraw that is still to come.
    if (this.queue.slice(-2).filter(({ kind }) => kind === 'resize').length === 2) return;
    const other = { ...size, rows: size.rows > 1 ? size.rows - 1 : size.rows + 1 };
    this.queue.push({ kind: 'resize', size: other }, { kind: 'resize', size });
    this.start();
  }

  /** Sends again at once, e.g. when the network is back. */
  resume() {
    this.rejected = false;
    this.backoff.skip();
    this.start();
  }

  stop() {
    this.stopped.abort();
    this.queue = [];
  }

  private start() {
    if (this.sending || this.rejected || this.stopped.signal.aborted) return;
    this.sending = true;
    void this.sendQueued().finally(() => {
      this.sending = false;
      // Input can arrive between the last look at the queue and this point.
      if (this.queue.length > 0) this.start();
    });
  }

  private async sendQueued() {
    while (!this.rejected && !this.stopped.signal.aborted) {
      const content = this.queue.shift();
      if (!content) return;
      await this.deliver(content);
    }
  }

  private async deliver(content: Content) {
    // Whether an earlier attempt may have been accepted.
    let uncertain = false;
    while (!this.stopped.signal.aborted) {
      const outcome = await this.api.send(
        {
          jobId: { value: this.jobId },
          writerId: this.writerId,
          seq: String(this.seq),
          ...requestContent(content),
        },
        AbortSignal.any([this.stopped.signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]),
      );
      if (this.stopped.signal.aborted) return;
      switch (outcome.kind) {
        case 'accepted':
          this.seq += 1;
          this.backoff.reset();
          return;
        case 'gap':
          this.seq = outcome.lastSeq + 1;
          break;
        case 'unknown-writer':
          this.writerId = newWriterId();
          this.seq = 1;
          if (uncertain && content.kind === 'data') {
            this.events.onUnconfirmed(content.bytes);
            return;
          }
          break;
        case 'closed':
          this.stop();
          this.events.onClosed();
          return;
        case 'unanswered':
          uncertain = true;
          break;
        case 'busy':
          break;
        case 'rejected':
          // Kept for `resume`: the usual cause is a missing token.
          this.queue.unshift(content);
          this.rejected = true;
          this.events.onRejected(outcome.message);
          return;
      }
      await this.backoff.wait(this.stopped.signal);
    }
  }
}
