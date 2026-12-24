import { useEffect, useEffectEvent, useRef } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import type { ConsoleScreen } from '@/lib/console/console-session';
import type { TerminalSize } from '@/lib/console/input-sender';

/** With more than this still to be drawn, output has to wait: xterm.js drops it at some point. */
const MAX_UNDRAWN_BYTES = 512 * 1024;

interface ConsoleTerminalProps {
  /** Called with the screen when it can show output; the result is called before it goes away. */
  onOpen: (screen: ConsoleScreen) => () => void;
  onInput: (bytes: Uint8Array) => void;
  onResize: (size: TerminalSize) => void;
}

export function ConsoleTerminal({ onOpen, onInput, onResize }: ConsoleTerminalProps) {
  const container = useRef<HTMLDivElement>(null);
  const opened = useEffectEvent(onOpen);
  const typed = useEffectEvent(onInput);
  const resized = useEffectEvent(onResize);

  useEffect(() => {
    const element = container.current!;
    const terminal = new Terminal({ cursorBlink: true, scrollback: 10_000 });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(element);
    fit.fit();

    let replaying = 0;
    let undrawnBytes = 0;
    const send = (bytes: Uint8Array) => {
      if (replaying === 0) typed(bytes);
    };
    const encoder = new TextEncoder();
    terminal.onData((text) => send(encoder.encode(text)));
    // Mouse reports are bytes, not text.
    terminal.onBinary((bytes) => send(Uint8Array.from(bytes, (byte) => byte.charCodeAt(0))));
    terminal.onResize(({ rows, cols }) => resized({ rows, cols }));
    const observer = new ResizeObserver(() => fit.fit());
    observer.observe(element);

    const close = opened({
      size: () => ({ rows: terminal.rows, cols: terminal.cols }),
      write(bytes, replay) {
        if (replay) replaying += 1;
        undrawnBytes += bytes.length;
        const drawn = new Promise<void>((resolve) => {
          terminal.write(bytes, () => {
            if (replay) replaying -= 1;
            undrawnBytes -= bytes.length;
            resolve();
          });
        });
        return undrawnBytes > MAX_UNDRAWN_BYTES ? drawn : Promise.resolve();
      },
      reset: () => terminal.reset(),
    });
    terminal.focus();
    return () => {
      close();
      observer.disconnect();
      terminal.dispose();
    };
  }, []);

  return <div ref={container} data-testid="console-terminal" className="h-full w-full" />;
}
