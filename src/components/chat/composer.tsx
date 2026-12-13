"use client";

import { useEffect, useRef } from "react";
import { ArrowUp, Square } from "lucide-react";
import clsx from "clsx";

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  streaming,
  disabled,
  sendOnEnter,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  sendOnEnter: boolean;
  placeholder: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [value]);

  const canSend = !disabled && value.trim().length > 0 && !streaming;
  return (
    <div className="rounded-2xl border border-border bg-surface p-2 shadow-lg shadow-black/[0.03] transition focus-within:border-brand/60 focus-within:ring-4 focus-within:ring-brand/10">
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label="Message"
          data-testid="composer"
          className="max-h-60 min-h-11 flex-1 resize-none bg-transparent px-2.5 py-2.5 text-[0.95rem] outline-none placeholder:text-muted/80"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && sendOnEnter && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) onSend();
            }
          }}
        />
        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            data-testid="stop"
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-text text-surface transition hover:opacity-85"
          >
            <Square className="size-4 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend}
            aria-label="Send message"
            data-testid="send"
            className={clsx(
              "grid size-10 shrink-0 place-items-center rounded-xl transition",
              canSend ? "bg-brand text-white shadow-md shadow-brand/30 hover:bg-brand-strong" : "bg-surface-2 text-muted",
            )}
          >
            <ArrowUp className="size-5" />
          </button>
        )}
      </div>
    </div>
  );
}
