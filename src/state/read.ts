import { useCallback, useEffect, useRef, useState } from "react";
import { explain } from "../chain/errors.ts";

export interface Reading<T> {
  data?: T;
  problem?: string;
  reload: () => Promise<void>;
}

/** Runs `read` when `deps` change and every `seconds` after that. Old data stays visible during a reload. */
export function useRead<T>(read: () => Promise<T>, deps: unknown[], seconds = 0): Reading<T> {
  const [state, setState] = useState<{ data?: T; problem?: string }>({});
  const run = useRef(0);
  const latest = useRef(read);
  latest.current = read;

  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const data = await latest.current();
      if (mine === run.current) setState({ data });
    } catch (error) {
      if (mine === run.current) setState((old) => ({ ...old, problem: explain(error) }));
    }
  }, []);

  useEffect(() => {
    setState({});
    void reload();
    const timer = seconds ? setInterval(() => void (document.hidden || reload()), seconds * 1000) : undefined;
    return () => {
      run.current++;
      clearInterval(timer);
    };
  }, [...deps, seconds, reload]);

  return { ...state, reload };
}

/** Seconds since 1970, ticking once a second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
