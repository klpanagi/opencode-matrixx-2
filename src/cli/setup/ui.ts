import type { Option } from "@clack/prompts";
import * as p from "@clack/prompts";

export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY) && !process.env.CI && process.env.TERM !== "dumb";
}

export type UiSpinner = {
  start(message?: string): void;
  stop(message?: string): void;
  cancel(message?: string): void;
  error(message?: string): void;
  message(message?: string): void;
  clear(): void;
};

export type Ui = {
  confirm(opts: { message: string; initialValue?: boolean }): Promise<boolean>;
  text(opts: {
    message: string;
    initialValue?: string;
    validate?: (value: string | undefined) => string | undefined;
  }): Promise<string>;
  select<Value extends string>(opts: {
    message: string;
    options: Option<Value>[];
    initialValue?: Value;
  }): Promise<Value>;
  multiselect<Value extends string>(opts: {
    message: string;
    options: Option<Value>[];
    initialValue?: Value[];
  }): Promise<Value[]>;
  note(message: string, title?: string): void;
  intro?(message: string): void;
  outro?(message: string): void;
  warn?(message: string): void;
  spinner(): UiSpinner;
};

function unwrap<T>(value: T | symbol): T {
  if (p.isCancel(value)) {
    p.cancel("Cancelled");
    process.exit(130);
  }
  return value;
}

export const defaultUi: Ui = {
  async confirm(opts) {
    return unwrap(await p.confirm(opts));
  },
  async text(opts) {
    return unwrap(await p.text(opts));
  },
  async select(opts) {
    return unwrap(await p.select(opts));
  },
  async multiselect(opts) {
    return unwrap(await p.multiselect({ message: opts.message, options: opts.options, initialValues: opts.initialValue }));
  },
  note(message, title) {
    p.note(message, title);
  },
  intro(message) {
    p.intro(message);
  },
  outro(message) {
    p.outro(message);
  },
  warn(message) {
    p.log.warn(message);
  },
  spinner() {
    return p.spinner();
  },
};
