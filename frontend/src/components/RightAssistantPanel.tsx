import type { ReactNode } from "react";

/** Coluna que agrupa direção do prompt e moodboard para os modos I2V e Omni. */
export default function RightAssistantPanel({ children }: { children: ReactNode }) {
  return <aside className="assistant-column">{children}</aside>;
}
