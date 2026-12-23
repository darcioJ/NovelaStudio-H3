import { Check, Film, LoaderCircle, Mic2, Pencil, Plus, ShieldCheck, Trash2, Users } from "lucide-react";
import type { Angulo, Entidade } from "../types";

const angles: Angulo[] = ["close", "frente", "perfil", "costas"];
const angleLabels: Record<Angulo, string> = { close: "Close", frente: "Frente", perfil: "Perfil", costas: "Costas" };

type Props = {
  count: number; cast: Entidade[]; locations: Entidade[]; kind: "character" | "location"; setKind: (kind: "character" | "location") => void;
  editing: Entidade | null; name: string; setName: (value: string) => void; anchor: string; setAnchor: (value: string) => void;
  voiceId: string; setVoiceId: (value: string) => void; saving: boolean; onSave: () => void;
  onEdit: (item: Entidade, kind: "character" | "location") => void; onCancel: () => void;
  onDelete: (item: Entidade, kind: "character" | "location") => void;
  onUploadAngle: (id: string, angle: Angulo, file?: File) => void; onUploadPlace: (id: string, file?: File) => void;
};

export default function CastLibraryView({ count, cast, locations, kind, setKind, editing, name, setName, anchor, setAnchor, voiceId, setVoiceId, saving, onSave, onEdit, onCancel, onDelete, onUploadAngle, onUploadPlace }: Props) {
  const items = kind === "character" ? cast : locations;
  return <main className="secondary-workspace">
    <div className="workspace-heading glass-heading"><div><p className="eyebrow">ACERVO VISUAL</p><h1>Elenco & Locações</h1></div><span className="library-count">{count} fichas cadastradas</span></div>
    <section className="library-layout">
      <div className="library-main">
        <div className="library-switch">
          <button className={kind === "character" ? "active" : ""} onClick={() => { setKind("character"); onCancel(); }}><Users size={16} /> Elenco <span>{cast.length}</span></button>
          <button className={kind === "location" ? "active" : ""} onClick={() => { setKind("location"); onCancel(); }}><Film size={16} /> Locações <span>{locations.length}</span></button>
        </div>
        <div className="library-grid">
          {items.map((item) => <article className="library-card" key={item.id}>
            <div className="library-card-head"><div className="library-avatar">{kind === "character" ? <Users size={20} /> : <Film size={20} />}</div><div><h3>{item.nome}</h3><span>{kind === "character" ? "PERSONAGEM" : "CENÁRIO"} · {Object.keys(item.fotos || {}).length || (item.fotos as string[]).length || 0} referências</span></div><div className="entity-actions"><button className="icon-button tiny" title="Editar" onClick={() => onEdit(item, kind)}><Pencil size={14} /></button><button className="icon-button tiny danger-hover" title="Remover" onClick={() => void onDelete(item, kind)}><Trash2 size={14} /></button></div></div>
            <p className="anchor-preview">{item.prompt_ancora_en}</p>
            {kind === "character" ? <div className="angle-grid">{angles.map((angle) => { const photos = item.fotos as Record<string, string>; return <label className={`angle-slot ${photos[angle] ? "filled" : ""}`} key={angle}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void onUploadAngle(item.id, angle, event.target.files?.[0])} /><span>{photos[angle] ? <Check size={13} /> : <Plus size={13} />}</span>{angleLabels[angle]}</label>; })}</div> : <div className="location-photos">{(item.fotos as string[]).map((photo, index) => <span key={`${photo}-${index}`}>REF {String(index + 1).padStart(2, "0")}</span>)}<label className="add-location-photo"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void onUploadPlace(item.id, event.target.files?.[0])} /><Plus size={13} /> Foto ampla</label></div>}
            {kind === "character" && item.elevenlabs_voice_id && <div className="voice-tag"><Mic2 size={12} /> Voz vinculada · {item.elevenlabs_voice_id}</div>}
          </article>)}
          {!items.length && <div className="library-empty"><div><Users size={22} /></div><b>Seu acervo começa aqui</b><span>Cadastre personagens e cenários para manter a continuidade visual.</span></div>}
        </div>
      </div>
      <aside className="panel-surface entity-form"><span className="eyebrow">{editing ? "EDITAR REGISTRO" : "NOVO REGISTRO"}</span><h2>{editing ? "Atualize a ficha" : kind === "character" ? "Adicionar personagem" : "Adicionar locação"}</h2>
        <div className="form-tabs"><button className={kind === "character" ? "active" : ""} onClick={() => { setKind("character"); onCancel(); }}>Personagem</button><button className={kind === "location" ? "active" : ""} onClick={() => { setKind("location"); onCancel(); }}>Locação</button></div>
        <label className="form-field"><span>Nome em tela</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder={kind === "character" ? "Ex.: Alana" : "Ex.: Estação Central"} /></label>
        <label className="form-field"><span>{kind === "character" ? "Descrição física âncora · inglês" : "Descrição do cenário · inglês"}</span><textarea value={anchor} onChange={(event) => setAnchor(event.target.value)} rows={6} placeholder={kind === "character" ? "A young Brazilian woman with warm brown skin, shoulder-length dark curls…" : "An old coastal train station at dawn, faded teal walls…"} /></label>
        {kind === "character" && <label className="form-field"><span>Voice ID ElevenLabs · opcional</span><input value={voiceId} onChange={(event) => setVoiceId(event.target.value)} placeholder="Ex.: voice_id" /></label>}
        <div className="form-tip"><ShieldCheck size={15} /><span>Fotos de referência são guardadas em Elenco/ ou Locações/ no armazenamento do projeto.</span></div>
        <div className="entity-form-actions"><button className="button button-secondary" onClick={onCancel}>Limpar</button><button className="button button-primary" onClick={onSave} disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}{editing ? "Salvar alterações" : "Criar ficha"}</button></div>
      </aside>
    </section>
  </main>;
}
