import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { accountUrl } from "../chain/explorer.ts";

export const short = (text: string) => `${text.slice(0, 6)}…${text.slice(-4)}`;

export const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function span(seconds: number): string {
  const units = [
    [86400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ] as const;
  const parts: string[] = [];
  let left = seconds;
  for (const [size, name] of units) {
    const n = Math.floor(left / size);
    left -= n * size;
    if (n) parts.push(`${n} ${name}${n > 1 ? "s" : ""}`);
  }
  if (left && parts.length < 2) parts.push(`${left} second${left > 1 ? "s" : ""}`);
  return parts.slice(0, 2).join(" and ") || "no time";
}

export function countdown(seconds: number): string {
  const s = Math.max(0, seconds);
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const clock = `${pad((s % 86400) / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}`;
  return s >= 86400 ? `${Math.floor(s / 86400)} d ${clock}` : clock;
}

/** The vellum everything is written on. There are three lengths of it, so that none has to be stretched much. */
export function Sheet({ children, arrives }: { children: ReactNode; /** Comes into view when it appears. */ arrives?: boolean }) {
  const box = useRef<HTMLElement>(null);
  const [length, setLength] = useState("middle");
  useLayoutEffect(() => {
    const measure = () => {
      const height = box.current!.offsetHeight;
      setLength(height < 900 ? "short" : height < 1500 ? "middle" : "long");
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    if (arrives) box.current!.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return () => watch.disconnect();
  }, [arrives]);
  return (
    <section className="sheet" ref={box} style={{ borderImageSource: `url(${import.meta.env.BASE_URL}scene/sheet-${length}.webp)` }}>
      {children}
    </section>
  );
}

/** `place` is where a seal still has to go. Old deeds mark it with L.S., for locus sigilli. */
export function Seal({ kind, size = 96, label }: { kind: "amber" | "green" | "place"; size?: number; label?: string }) {
  if (kind === "place") {
    return (
      <span className="place" style={{ width: size * 0.82, height: size * 0.82, margin: size * 0.09, fontSize: size * 0.24 }} title={label}>
        L.S.
      </span>
    );
  }
  return (
    <img
      className={size < 100 ? "seal small" : "seal"}
      src={`${import.meta.env.BASE_URL}scene/seal-${kind}.webp`}
      width={size}
      height={size}
      alt={label ?? ""}
      title={label}
    />
  );
}

export function Addr({ of, full }: { of: Address; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(of);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <span className="addr">
      <a href={accountUrl(of)} target="_blank" rel="noreferrer" title={of}>
        {full ? of : short(of)}
      </a>
      <button type="button" className="link" onClick={() => void copy()} aria-label={`Copy ${of}`}>
        {copied ? "copied" : "copy"}
      </button>
    </span>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "password";
  placeholder?: string;
  hint?: ReactNode;
  problem?: string;
  autoFocus?: boolean;
  onEnter?: () => void;
  wide?: boolean;
  /** Room for 24 words. */
  long?: boolean;
}

export function Field({ label, value, onChange, type = "text", placeholder, hint, problem, autoFocus, onEnter, wide, long }: FieldProps) {
  const id = useId();
  const shared = {
    id,
    value,
    placeholder,
    autoFocus,
    autoComplete: "off",
    spellCheck: false,
    "aria-invalid": !!problem,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !onEnter) return;
      event.preventDefault();
      onEnter();
    },
  };
  return (
    <div className={wide || long ? "field wide" : "field"}>
      <label htmlFor={id}>{label}</label>
      {long ? <textarea rows={3} {...shared} /> : <input type={type} {...shared} />}
      {(problem || hint) && <p className={problem ? "problem" : "note"}>{problem || hint}</p>}
    </div>
  );
}

interface ChoiceProps<T extends string | number> {
  label: string;
  options: readonly { value: T; text: ReactNode; note?: ReactNode }[];
  value: T | undefined;
  onChange: (value: T) => void;
  inline?: boolean;
}

/** One of a few, all visible at once. */
export function Choice<T extends string | number>({ label, options, value, onChange, inline }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset className={inline ? "choice inline" : "choice"}>
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option.value} data-on={option.value === value}>
          <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span>{option.text}</span>
          {option.note && <small>{option.note}</small>}
        </label>
      ))}
    </fieldset>
  );
}

export function Popover({ button, children }: { button: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="popover" ref={box}>
      <button type="button" className="button small" aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && <div className="popover-body">{children(() => setOpen(false))}</div>}
    </div>
  );
}
