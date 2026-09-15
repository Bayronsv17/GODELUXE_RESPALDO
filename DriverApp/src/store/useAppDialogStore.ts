import type { AlertButton, AlertOptions } from 'react-native';
import { create } from 'zustand';

type QueuedDialog = { id: number; title: string; message?: string; buttons?: AlertButton[]; options?: AlertOptions };
let nextId = 0;
export const useAppDialogStore = create<{ queue: QueuedDialog[] }>(() => ({ queue: [] }));

/** Explicit replacement for app-owned native alerts, including calls from hooks. */
export const AppAlert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    useAppDialogStore.setState(state => ({ queue: [...state.queue, { id: ++nextId, title, message, buttons, options }] }));
  },
};

// Consume before invoking callbacks so double taps cannot repeat an operation and
// a callback can safely enqueue its follow-up message.
export function consumeAppDialog(id: number): boolean {
  if (useAppDialogStore.getState().queue[0]?.id !== id) return false;
  useAppDialogStore.setState(state => ({ queue: state.queue.slice(1) }));
  return true;
}
