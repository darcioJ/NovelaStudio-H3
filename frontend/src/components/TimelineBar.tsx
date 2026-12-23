import type { ReactNode } from "react";

/** Timeline fixa da fila e da galeria de takes. */
export default function TimelineBar({ children }: { children: ReactNode }) {
  return <section className="timeline-dock" aria-label="Timeline, fila e galeria">{children}</section>;
}
