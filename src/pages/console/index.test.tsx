import { StrictMode, useEffect } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsoleScreen } from '@/lib/console/console-session';
import { loadSession, saveSession } from '@/lib/console/saved-session';
import { type FakeApi, exitItem, outputItem } from '@/lib/console/test-support';
import Console from './index';

const mocks = vi.hoisted(() => ({
  api: undefined as unknown as FakeApi,
  screen: { size: () => ({ rows: 24, cols: 80 }), write: vi.fn(), reset: vi.fn() },
}));

vi.mock('@/lib/console/feed-api', async () => {
  const { FakeApi } = await import('@/lib/console/test-support');
  mocks.api = new FakeApi();
  return { grpcFeedApi: mocks.api };
});
vi.mock('@/components/console/console-terminal', () => ({
  ConsoleTerminal: function FakeTerminal({
    onOpen,
  }: {
    onOpen: (screen: ConsoleScreen) => () => void;
  }) {
    // Opens once, as the real terminal does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => onOpen(mocks.screen), []);
    return null;
  },
}));
vi.mock('./start-form', () => ({
  StartForm: ({
    onStart,
    onAttach,
  }: {
    onStart: (values: unknown) => void;
    onAttach: (jobId: string) => void;
  }) => (
    <>
      <button
        onClick={() =>
          onStart({
            workerId: '3',
            argsProto: 'syntax = "proto3"; message Args { string command = 1; }',
            args: { command: 'sh' },
            keepRunning: false,
          })
        }
      >
        start
      </button>
      <button onClick={() => onAttach('9')}>attach</button>
    </>
  ),
}));

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const feed = (change: () => void) =>
  act(async () => {
    change();
    await Promise.resolve();
  });

describe('Console', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mocks.api.streams.length = 0;
    mocks.api.listenedAfter.length = 0;
    mocks.api.terminated.length = 0;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts a job and shows how it ended', async () => {
    render(<Console />);
    click('start');
    await feed(() => mocks.api.announceJobId('7'));
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'start' })).not.toBeInTheDocument();
    await feed(() => {
      mocks.api.stream.push(outputItem(1, '$ '));
      mocks.api.stream.push(outputItem(3, 'x'));
      mocks.api.stream.push(exitItem(4, 2));
      mocks.api.stream.push({ seq: '5', end: { metadata: {}, error: undefined } });
    });
    expect(await screen.findByText('Ended')).toBeInTheDocument();
    expect(screen.getByText('Exit code 2')).toBeInTheDocument();
    expect(screen.getByText('1 piece of output was dropped.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'start' })).toBeInTheDocument();
  });

  it('continues the session of this tab after a reload', () => {
    saveSession({ jobId: '7', lastSeq: 5 });
    render(
      <StrictMode>
        <Console />
      </StrictMode>,
    );
    expect(screen.getByText('Job 7')).toBeInTheDocument();
    expect(mocks.api.streams.filter((stream) => !stream.aborted)).toHaveLength(1);
    expect(mocks.api.listenedAfter.every((seq) => seq === 0)).toBe(true);
  });

  it('separates disconnecting from terminating', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Console />);
    click('attach');
    click('Disconnect');
    expect(screen.getByText('Disconnected')).toBeInTheDocument();
    expect(mocks.api.terminated).toHaveLength(0);
    click('Reconnect');
    expect(screen.getByText('Connected')).toBeInTheDocument();
    click('Terminate');
    expect(mocks.api.terminated).toHaveLength(0);
    confirm.mockReturnValue(true);
    await feed(() => click('Terminate'));
    expect(mocks.api.terminated).toEqual(['9']);
  });

  it('lets go of a job that goes on', () => {
    render(<Console />);
    click('attach');
    expect(loadSession()?.jobId).toBe('9');
    click('Disconnect');
    click('Leave');
    expect(loadSession()).toBeUndefined();
    expect(mocks.api.terminated).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'start' })).toBeInTheDocument();
  });

  it('stops receiving when the page is left', () => {
    const { unmount } = render(<Console />);
    click('attach');
    unmount();
    expect(mocks.api.stream.aborted).toBe(true);
    expect(loadSession()?.jobId).toBe('9');
  });
});
