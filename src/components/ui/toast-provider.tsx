"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";

import { cn } from "@/lib/utils";

type ToastVariant = "success" | "error" | "info";

type ToastItem = {
  id: string;
  message: string;
  variant: ToastVariant;
};

type ToastOptions = {
  duration?: number;
};

type ToastApi = {
  success: (message: string, options?: ToastOptions) => string;
  error: (message: string, options?: ToastOptions) => string;
  info: (message: string, options?: ToastOptions) => string;
  dismiss: (id: string) => void;
};

const DEFAULT_TOAST_DURATION = 4_000;
const MAX_VISIBLE_TOASTS = 3;

const ToastContext = createContext<ToastApi | null>(null);

const TOAST_STYLES = {
  success: {
    className: "border-success/20 bg-success-soft text-success",
    icon: CircleCheck,
  },
  error: {
    className: "border-danger/20 bg-danger-soft text-danger",
    icon: CircleAlert,
  },
  info: {
    className: "border-primary/20 bg-primary-soft text-primary",
    icon: Info,
  },
} as const;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const activeToastIdsRef = useRef<string[]>([]);
  const nextToastIdRef = useRef(0);
  const timersRef = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);

    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }

    activeToastIdsRef.current = activeToastIdsRef.current.filter(
      (toastId) => toastId !== id,
    );
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (variant: ToastVariant, message: string, options: ToastOptions = {}) => {
      nextToastIdRef.current += 1;
      const id = `toast-${nextToastIdRef.current}`;
      const nextIds = [...activeToastIdsRef.current, id];
      const evictedIds = nextIds.slice(0, -MAX_VISIBLE_TOASTS);

      for (const evictedId of evictedIds) {
        const timer = timersRef.current.get(evictedId);

        if (timer !== undefined) {
          window.clearTimeout(timer);
          timersRef.current.delete(evictedId);
        }
      }

      activeToastIdsRef.current = nextIds.slice(-MAX_VISIBLE_TOASTS);
      setToasts((current) => [
        ...current.filter((toast) => !evictedIds.includes(toast.id)),
        { id, message, variant },
      ]);

      const timer = window.setTimeout(
        () => dismiss(id),
        options.duration ?? DEFAULT_TOAST_DURATION,
      );
      timersRef.current.set(id, timer);

      return id;
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message, options) => showToast("success", message, options),
      error: (message, options) => showToast("error", message, options),
      info: (message, options) => showToast("info", message, options),
      dismiss,
    }),
    [dismiss, showToast],
  );

  useEffect(
    () => () => {
      for (const timer of timersRef.current.values()) {
        window.clearTimeout(timer);
      }

      timersRef.current.clear();
    },
    [],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-label="通知"
        className="pointer-events-none fixed inset-x-4 top-20 z-[70] flex flex-col gap-3 sm:inset-x-auto sm:top-6 sm:right-6 sm:w-full sm:max-w-sm"
      >
        {toasts.map((toast) => {
          const style = TOAST_STYLES[toast.variant];
          const Icon = style.icon;
          const isError = toast.variant === "error";

          return (
            <div
              aria-atomic="true"
              aria-live={isError ? "assertive" : "polite"}
              className={cn(
                "pointer-events-auto flex max-w-full items-start gap-3 rounded-xl border px-4 py-3 text-sm leading-5 shadow-lg",
                style.className,
              )}
              key={toast.id}
              role={isError ? "alert" : "status"}
            >
              <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p className="min-w-0 flex-1 break-words">{toast.message}</p>
              <button
                aria-label="关闭通知"
                className="focus-visible:ring-primary-ring hover:bg-surface/60 -m-2 flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-none"
                onClick={() => dismiss(toast.id)}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);

  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }

  return context;
}
