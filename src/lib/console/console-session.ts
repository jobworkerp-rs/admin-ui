import { ClientError, Status } from 'nice-grpc-web';
import { isPermanentError } from '@/lib/grpc-utils';
import type { ResultOutputItem } from '@/lib/grpc/jobworkerp/data/common';
import type { EnqueueWithFeedRequest } from '@/lib/grpc/jobworkerp/service/job_feed';
import { Backoff } from './backoff';
import type { FeedApi } from './feed-api';
import { InputSender, type TerminalSize } from './input-sender';
import { clearSession, saveSession } from './saved-session';
import { decodeSessionOutput } from './terminal-output';

export type ConsolePhase =
  | 'starting'
  | 'connected'
  | 'reconnecting'
  /** The job goes on, but this console does not receive its output. */
  | 'detached'
  | 'ended'
  /** The job has ended and its output is gone. */
  | 'lost'
  /** The job was not started, as far as known. */
  | 'failed';

export interface ConsoleState {
  phase: ConsolePhase;
  jobId?: string;
  exitCode?: number;
  error?: string;
  /** Number of output items that were dropped before they could be shown. */
  missing: number;
  /** Input that may or may not have been entered. */
  unconfirmed: string[];
  inputClosed: boolean;
  /** The server refused input, which waits for `reconnect`. */
  inputRefused: boolean;
}

export interface ConsoleScreen {
  size(): TerminalSize;
  /**
   * Shows output. For a `replay` the terminal must not answer the queries in
   * the output: the program got its answers when the output was new.
   * Resolves when the screen is ready for more.
   */
  write(bytes: Uint8Array, replay: boolean): Promise<void>;
  /** Empties the screen before the output is shown from the start. */
  reset(): void;
}

/** Whether there is nothing to connect to in this phase. */
export function isOver(phase: ConsolePhase): boolean {
  return phase === 'ended' || phase === 'lost' || phase === 'failed';
}

function errorMessage(error: unknown): string {
  return error instanceof ClientError ? error.details : String(error);
}

/** One job on a terminal: receives its output across disconnections and sends its input. */
export class ConsoleSession {
  private readonly api: FeedApi;
  private readonly screen: ConsoleScreen;
  private readonly onChange: (state: ConsoleState) => void;
  private readonly backoff = new Backoff();
  private state: ConsoleState;
  private input: InputSender | undefined;
  private disposed = false;
  private lastSeq = 0;
  /** Output up to here was shown before, by the page that was reloaded. */
  private replayUntil = 0;
  private detached = new AbortController();
  /** Aborts one connection only. */
  private connection = new AbortController();

  private constructor(
    api: FeedApi,
    screen: ConsoleScreen,
    onChange: (state: ConsoleState) => void,
    phase: ConsolePhase,
  ) {
    this.api = api;
    this.screen = screen;
    this.onChange = onChange;
    this.state = {
      phase,
      missing: 0,
      unconfirmed: [],
      inputClosed: false,
      inputRefused: false,
    };
    onChange(this.state);
  }

  static start(
    api: FeedApi,
    screen: ConsoleScreen,
    request: EnqueueWithFeedRequest,
    onChange: (state: ConsoleState) => void,
  ): ConsoleSession {
    const session = new ConsoleSession(api, screen, onChange, 'starting');
    screen.reset();
    void session.receive(session.enqueue(request));
    return session;
  }

  /** Shows the output of a job that already runs, from the oldest that is kept. */
  static attach(
    api: FeedApi,
    screen: ConsoleScreen,
    jobId: string,
    shownUntil: number,
    onChange: (state: ConsoleState) => void,
  ): ConsoleSession {
    const session = new ConsoleSession(api, screen, onChange, 'reconnecting');
    session.replayUntil = shownUntil;
    session.setJobId(jobId);
    void session.receive(session.listen());
    return session;
  }

  write(bytes: Uint8Array) {
    this.input?.write(bytes);
  }

  resize(size: TerminalSize) {
    this.input?.resize(size);
  }

  /** Stops receiving; the job goes on. */
  detach() {
    if (this.isOver() || !this.state.jobId) return;
    this.detached.abort();
    this.connection.abort();
    this.update({ phase: 'detached' });
  }

  /** Connects again at once: after `detach`, or when the network is back. */
  reconnect() {
    if (this.isOver() || !this.state.jobId) return;
    this.update({ inputRefused: false });
    this.input?.resume();
    if (this.detached.signal.aborted) {
      this.detached = new AbortController();
      this.backoff.reset();
      this.update({ phase: 'reconnecting', error: undefined });
      void this.receive(this.listen());
    } else {
      // The browser may not have noticed that the connection is dead.
      this.connection.abort();
      this.backoff.skip();
    }
  }

  /** Replaces a connection that may have died with the network. */
  handleOnline() {
    if (!this.detached.signal.aborted) this.reconnect();
  }

  async terminate() {
    if (this.isOver() || !this.state.jobId) return;
    await this.api.terminate(this.state.jobId);
    // Shows how the job ended.
    if (this.detached.signal.aborted) this.reconnect();
  }

  /** Lets go of everything; the job goes on and can be attached again. */
  dispose() {
    this.disposed = true;
    this.detached.abort();
    this.connection.abort();
    this.input?.stop();
  }

  /** Like `dispose`, and the page does not continue the job after a reload. */
  leave() {
    this.dispose();
    clearSession();
    this.screen.reset();
  }

  private isOver(): boolean {
    return this.disposed || isOver(this.state.phase);
  }

  private update(change: Partial<ConsoleState>) {
    this.state = { ...this.state, ...change };
    this.onChange(this.state);
  }

  private finish(change: Partial<ConsoleState>) {
    this.input?.stop();
    clearSession();
    this.update({ ...change, inputClosed: true });
  }

  private setJobId(jobId: string) {
    if (this.state.jobId) return;
    this.input = new InputSender(this.api, jobId, {
      onClosed: () => this.update({ inputClosed: true }),
      onUnconfirmed: (bytes) =>
        this.update({
          unconfirmed: [...this.state.unconfirmed, new TextDecoder().decode(bytes)],
        }),
      onRejected: (error) => this.update({ error, inputRefused: true }),
    });
    this.input.resize(this.screen.size());
    this.update({ jobId });
    this.save();
  }

  private save() {
    if (!this.state.jobId) return;
    // A reload during the replay must not take the rest of it for new output.
    const lastSeq = Math.max(this.lastSeq, this.replayUntil);
    saveSession({ jobId: this.state.jobId, lastSeq });
  }

  private connect(): AbortSignal {
    this.connection = new AbortController();
    return this.connection.signal;
  }

  private enqueue(request: EnqueueWithFeedRequest) {
    return this.api.enqueue(request, this.connect(), (jobId) => {
      this.setJobId(jobId);
      this.connected();
    });
  }

  private listen() {
    if (this.lastSeq === 0) this.screen.reset();
    return this.api.listen(this.state.jobId!, this.lastSeq, this.connect(), () => this.connected());
  }

  private connected() {
    if (!this.detached.signal.aborted) this.update({ phase: 'connected', error: undefined });
  }

  private async receive(output: AsyncIterable<ResultOutputItem>) {
    const { signal } = this.detached;
    let current = output;
    while (!(await this.receiveUntilClosed(current, signal))) {
      this.update({ phase: 'reconnecting' });
      await this.backoff.wait(signal);
      if (signal.aborted) return;
      current = this.listen();
    }
  }

  /** Returns whether to stop receiving. */
  private async receiveUntilClosed(
    output: AsyncIterable<ResultOutputItem>,
    signal: AbortSignal,
  ): Promise<boolean> {
    try {
      for await (const item of output) {
        if (signal.aborted) return true;
        this.backoff.reset();
        if (await this.show(item)) return true;
      }
      // Without the End, a stream that closed normally is a disconnection too.
      return signal.aborted;
    } catch (error) {
      return signal.aborted || this.failed(error);
    }
  }

  private failed(error: unknown): boolean {
    const message = errorMessage(error);
    if (!this.state.jobId) {
      this.finish({ phase: 'failed', error: message });
      return true;
    }
    if (error instanceof ClientError && error.code === Status.NOT_FOUND) {
      this.finish({ phase: 'lost', error: message });
      return true;
    }
    if (isPermanentError(error)) {
      this.detached.abort();
      this.update({ phase: 'detached', error: message });
      return true;
    }
    return false;
  }

  /** Returns whether the item was the last one. */
  private async show(item: ResultOutputItem): Promise<boolean> {
    const seq = Number(item.seq ?? 0);
    const isNew = seq > this.lastSeq;
    const skipped = isNew ? seq - this.lastSeq - 1 : 0;
    if (isNew) this.lastSeq = seq;
    if (item.end) {
      this.countMissing(skipped);
      const error = item.end.error;
      this.finish({ phase: 'ended', error: error?.message });
      return true;
    }
    if (!isNew) return false;
    const output = item.data && decodeSessionOutput(item.data);
    this.countMissing(output ? skipped : skipped + 1);
    this.save();
    if (output?.kind === 'exit') this.update({ exitCode: output.exitCode });
    if (output?.kind === 'output') {
      await this.screen.write(output.bytes, seq <= this.replayUntil);
    }
    return false;
  }

  private countMissing(count: number) {
    if (count === 0) return;
    this.update({ missing: this.state.missing + count });
    this.input?.redraw(this.screen.size());
  }
}
