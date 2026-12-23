import { useCallback, useEffect, useRef, useState } from "react";
import { explain, wasRejected } from "../chain/errors.ts";
import type { Say } from "../chain/send.ts";

const DOWN = 16; // the still on which the matrix sits in the wax
const LAST = 35;
const address = (i: number) => `${import.meta.env.BASE_URL}scene/press/${String(i).padStart(2, "0")}.webp`;

// what the press does must not depend on its pictures, so one that fails to load is left out
const pictures: Promise<HTMLImageElement | undefined>[] = [];
const load = (i: number) =>
  (pictures[i] ??= (async () => {
    const picture = new Image();
    picture.src = address(i);
    await picture.decode();
    return picture;
  })().catch(() => {
    delete pictures[i];
    return undefined;
  }));
const loadAll = () => Promise.all(Array.from({ length: LAST + 1 }, (_, i) => load(i)));

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Props {
  label: string;
  note?: React.ReactNode;
  disabled?: boolean;
  /** Does the work. The matrix stays in the wax until it ends, and leaves no mark if it throws. */
  run: (say: Say) => Promise<unknown>;
  onDone?: () => void;
  children?: React.ReactNode;
}

export function Press({ label, note, disabled, run, onDone, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const at = useRef(0);
  const [busy, setBusy] = useState(false);
  const [sealed, setSealed] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");

  const draw = useCallback(async (i: number) => {
    at.current = i;
    const picture = await load(i);
    const context = canvas.current?.getContext("2d");
    if (!picture || !context || at.current !== i) return;
    context.clearRect(0, 0, picture.width, picture.height);
    context.drawImage(picture, 0, 0);
  }, []);

  useEffect(() => void draw(0).then(loadAll), [draw]);

  const play = useCallback(
    async (from: number, to: number) => {
      if (still()) return draw(to);
      await loadAll();
      const step = Math.sign(to - from);
      await new Promise<void>((done) => {
        let i = from;
        let last = 0;
        const tick = (time: number) => {
          if (time - last > 30) {
            last = time;
            void draw(i);
            if (i === to) return done();
            i += step;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    },
    [draw],
  );

  const press = async () => {
    if (busy || sealed || disabled) return;
    setBusy(true);
    setProblem("");
    const down = play(0, DOWN);
    try {
      await run(setStatus);
      await down;
      setStatus("");
      await play(DOWN + 1, LAST);
      setSealed(true);
      onDone?.();
    } catch (error) {
      await down;
      setProblem(explain(error));
      if (!wasRejected(error)) console.error(error);
      await play(DOWN - 1, 0);
    }
    setStatus("");
    setBusy(false);
  };

  return (
    <div className="press">
      <canvas
        ref={canvas}
        width={1200}
        height={940}
        aria-hidden="true"
        onClick={() => void press()}
        data-live={!busy && !sealed && !disabled}
      />
      <div className="press-side">
        {children}
        <button type="button" className="button" disabled={busy || sealed || disabled} onClick={() => void press()}>
          {sealed ? "Sealed" : label}
        </button>
        <p className="status" role="status">
          {status}
        </p>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        {note && !busy && !problem && <p className="note">{note}</p>}
      </div>
    </div>
  );
}
