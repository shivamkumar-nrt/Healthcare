'use client';

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { ApiError } from './http';

/**
 * One place for "did that work?".
 *
 * Every screen in this app now writes to a real database, so a click that
 * silently fails is the worst outcome available - the counter believes stock
 * moved when it did not. Nothing calls the API without reporting the result
 * through here.
 */

export type ToastTone = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContextType {
  notify: (message: string, tone?: ToastTone) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  /** Runs a mutation and reports both outcomes. Returns null when it failed. */
  run: <T>(
    action: () => Promise<T>,
    messages: {
      success: string | ((result: T) => string);
      failure?: string;
      /**
       * Said instead of the server's bare "Permission denied" when the call is
       * refused for the role: which permission is missing, and where it is
       * granted. A 403 names neither.
       */
      forbidden?: string;
    },
  ) => Promise<T | null>;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

/*
 * Solid fills, not tints. A 15% tint over a blurred page read differently on
 * every screen behind it — over a busy table an error was nearly invisible.
 * Each fill is paired with its own foreground token, which the theme keeps at
 * a readable contrast in both light and dark.
 */
const TONE_STYLES: Record<ToastTone, string> = {
  success: 'border-success bg-success text-success-foreground',
  error: 'border-danger bg-danger text-danger-foreground',
  info: 'border-info bg-info text-info-foreground',
};

const TONE_ICONS: Record<ToastTone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = nextId.current;
      nextId.current += 1;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      // Errors stay longer: they usually name something the operator must fix.
      window.setTimeout(() => dismiss(id), tone === 'error' ? 8000 : 4000);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextType>(() => {
    const success = (message: string) => notify(message, 'success');
    const error = (message: string) => notify(message, 'error');
    const info = (message: string) => notify(message, 'info');

    return {
      notify,
      success,
      error,
      info,
      run: async (action, messages) => {
        try {
          const result = await action();
          const text =
            typeof messages.success === 'function' ? messages.success(result) : messages.success;
          success(text);
          return result;
        } catch (err) {
          if (messages.forbidden && err instanceof ApiError && err.isForbidden) {
            error(messages.forbidden);
            return null;
          }
          error(err instanceof Error ? err.message : (messages.failure ?? 'Something went wrong.'));
          return null;
        }
      },
    };
  }, [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed top-24 right-5 z-[100] flex flex-col gap-2 w-80 max-w-[calc(100vw-2.5rem)]">
        {toasts.map((toast) => {
          const Icon = TONE_ICONS[toast.tone];
          return (
            <div
              key={toast.id}
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold shadow-2xl ${
                TONE_STYLES[toast.tone]
              }`}
            >
              <Icon className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 break-words">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss"
                className="opacity-80 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextType {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return context;
}
