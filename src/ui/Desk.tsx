import type { ReactNode } from "react";

/** The writing desk behind every inner page: sheets on the left, plain explanations on the leather. */
export function Desk({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="desk">
      <main>{children}</main>
      {aside && <aside>{aside}</aside>}
    </div>
  );
}
