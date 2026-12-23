import type { ReactNode } from "react";

/** Moldura do palco; o conteúdo interno recebe os controles ligados ao estado global da produção. */
export default function StagePreview({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`stage-column ${className}`}>{children}</section>;
}
