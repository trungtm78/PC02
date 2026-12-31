import { useSyncExternalStore } from 'react';

export interface FlashMessage {
  id: number;
  text: string;
}

/** Long enough to read a sentence with a record's number in it. */
const SHOWN_FOR_MS = 8000;

let current: FlashMessage | null = null;
let count = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const show = (next: FlashMessage | null) => {
  clearTimeout(timer);
  current = next;
  if (next) timer = setTimeout(() => show(null), SHOWN_FOR_MS);
  for (const listener of listeners) listener();
};

/**
 * Says that an action succeeded, on whatever screen comes next: a form that saves and leaves for the list has no
 * place of its own left to say it (BH-33). Shown by `<FlashMessageBar>`, once, in the frame of the app.
 */
export function flashSuccess(text: string): void {
  show({ id: ++count, text });
}

export const dismissFlash = (): void => show(null);

export function useFlashMessage(): FlashMessage | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
