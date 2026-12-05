import { writable } from "svelte/store";

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
  id: number;
  resolve: (value: boolean) => void;
}

export const confirmState = writable<ConfirmRequest | null>(null);
let counter = 0;

/** Promise-based confirmation used instead of the blocking window.confirm(). */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    confirmState.set({ id: ++counter, ...options, resolve });
  });
}

export function resolveConfirm(value: boolean): void {
  confirmState.update((request) => {
    request?.resolve(value);
    return null;
  });
}
