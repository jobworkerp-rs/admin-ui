import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsoleScreen } from '@/lib/console/console-session';
import { ConsoleTerminal } from './console-terminal';

const ASK_CURSOR_POSITION = new TextEncoder().encode('\x1b[6n');

describe('ConsoleTerminal', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ addListener() {}, removeListener() {} }));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function open() {
    let screen!: ConsoleScreen;
    const onInput = vi.fn();
    const onClose = vi.fn();
    const { unmount } = render(
      <ConsoleTerminal
        onOpen={(opened) => {
          screen = opened;
          return onClose;
        }}
        onInput={onInput}
        onResize={vi.fn()}
      />,
    );
    const inputs = () => onInput.mock.calls.map(([bytes]) => new TextDecoder().decode(bytes));
    return { screen, inputs, onClose, unmount };
  }

  it('answers the queries of new output but not of replayed output', async () => {
    const { screen, inputs } = open();
    screen.write(ASK_CURSOR_POSITION, true);
    screen.write(new TextEncoder().encode('ab'), true);
    screen.write(ASK_CURSOR_POSITION, false);
    await vi.waitFor(() => expect(inputs()).toEqual(['\x1b[1;3R']));
  });

  it('asks for no more output while much of it is not drawn yet', async () => {
    const { screen } = open();
    const text = new Uint8Array(400 * 1024).fill(97);
    let ready = false;
    await screen.write(text, false);
    const waiting = screen.write(text, false).then(() => {
      ready = true;
    });
    await Promise.resolve();
    expect(ready).toBe(false);
    await waiting;
    expect(ready).toBe(true);
  });

  it('tells its size and when it goes away', () => {
    const { screen, onClose, unmount } = open();
    expect(screen.size()).toEqual({ rows: 24, cols: 80 });
    unmount();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
