import { AudioLines, Aperture, BookOpen, Clapperboard, ChevronRight, Settings2, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { Aba } from "../types";

type Props = {
  aba: Aba;
  onNavigate: (aba: Aba) => void;
  capitulo: number;
  cena: number;
  onCapituloChange: (value: number) => void;
  onCenaChange: (value: number) => void;
  online: boolean;
  wsOnline: boolean;
};

function NavPill({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return <button className={`nav-button ${active ? "selected" : ""}`} onClick={onClick}>{icon}{children}</button>;
}

export default function TopBar({ aba, onNavigate, capitulo, cena, onCapituloChange, onCenaChange, online, wsOnline }: Props) {
  return <header className="glass-topbar">
    <a className="brand" href="./" aria-label="NovelaStudio H3 início">
      <div className="brand-mark"><Clapperboard size={21} strokeWidth={1.6} /></div>
      <div><strong>Novela<span>Studio</span> <em>H3</em></strong><small>VIDRA · ESTÚDIO DE CENA</small></div>
    </a>
    <nav className="glass-nav" aria-label="Módulos do estúdio">
      <NavPill active={aba === "i2v"} onClick={() => onNavigate("i2v")} icon={<Aperture size={15} />}>I2V</NavPill>
      <NavPill active={aba === "omni"} onClick={() => onNavigate("omni")} icon={<AudioLines size={15} />}>Modo Omni</NavPill>
      <NavPill active={aba === "diretor"} onClick={() => onNavigate("diretor")} icon={<BookOpen size={15} />}>Diretor IA</NavPill>
      <NavPill active={aba === "biblioteca"} onClick={() => onNavigate("biblioteca")} icon={<Users size={15} />}>Elenco & Locações</NavPill>
      <NavPill active={aba === "configuracoes"} onClick={() => onNavigate("configuracoes")} icon={<Settings2 size={15} />}>Configurações</NavPill>
    </nav>
    <div className="top-scene-fields">
      <label><span>CAP.</span><input aria-label="Capítulo" type="number" min="1" value={capitulo} onChange={(event) => onCapituloChange(Number(event.target.value))} /></label>
      <ChevronRight size={13} />
      <label><span>CENA</span><input aria-label="Cena" type="number" min="1" value={cena} onChange={(event) => onCenaChange(Number(event.target.value))} /></label>
    </div>
    <div className="top-health">
      <span className={`health-pill ${online ? "healthy" : ""}`}><i />ComfyUI {online ? "online" : "offline"}</span>
      <span className={`health-pill ${wsOnline ? "healthy" : ""}`}><i />WS {wsOnline ? "ao vivo" : "reconectando"}</span>
    </div>
  </header>;
}
