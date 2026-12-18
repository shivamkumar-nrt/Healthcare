/**
 * The queue behind `useConfirm()`: a request waits until the person answers
 * the confirmation box. Plain .ts so it can be tested without React.
 */
export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button and "cannot be undone" wording. Default true. */
  destructive?: boolean;
}

export type ResolvedConfirmOptions = Required<ConfirmOptions>;

export function withConfirmDefaults(options: ConfirmOptions): ResolvedConfirmOptions {
  const destructive = options.destructive ?? true;
  return {
    title: options.title,
    description: options.description ?? (destructive ? "This cannot be undone." : ""),
    confirmLabel: options.confirmLabel ?? "Confirm",
    cancelLabel: options.cancelLabel ?? "Cancel",
    destructive,
  };
}

interface Pending {
  options: ResolvedConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

export function createConfirmStore() {
  const queue: Pending[] = [];
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  return {
    request(options: ConfirmOptions): Promise<boolean> {
      return new Promise<boolean>((resolve) => {
        queue.push({ options: withConfirmDefaults(options), resolve });
        if (queue.length === 1) notify();
      });
    },
    current(): ResolvedConfirmOptions | null {
      return queue[0]?.options ?? null;
    },
    answer(confirmed: boolean) {
      const pending = queue.shift();
      if (!pending) return;
      pending.resolve(confirmed);
      notify();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type ConfirmStore = ReturnType<typeof createConfirmStore>;
