import { mediaUrl } from "../services/api";

import { Film, Layers3, Plus, Users } from "lucide-react";
import { useState } from "react";
import type { Angulo, Ativo, Entidade, ReferenciaAlocada, ReferenciaEscolhida } from "../types";

const angles: Angulo[] = ["close", "frente", "perfil", "costas"];
const angleLabels: Record<Angulo, string> = { close: "Close", frente: "Frente", perfil: "Perfil", costas: "Costas" };

export function ReferencePicker({
  cast,
  locations,
  selected,
  onToggle,
  onAllocate,
  allocated,
  includeAnchors,
  onAnchors,
  assets = [],
  showAllocation = true,
  showAnchors = true,
}: {
  cast: Entidade[];
  locations: Entidade[];
  selected: ReferenciaEscolhida[];
  onToggle: (ref: ReferenciaEscolhida) => void;
  onAllocate: () => void;
  allocated: ReferenciaAlocada[];
  includeAnchors: boolean;
  onAnchors: (value: boolean) => void;
  assets?: Ativo[];
  showAllocation?: boolean;
  showAnchors?: boolean;
}) {
  return (
    <div className="reference-section">
      <div className="section-heading">
        <div>
          <span className="eyebrow">BIBLIOTECA VISUAL</span>
          <h3>
            Referências do take{" "}
            <span className="ref-counter">{selected.length}/9</span>
          </h3>
        </div>
        {showAllocation && <button className="button button-quiet compact" onClick={onAllocate}><Layers3 size={14} /> Alocar @image</button>}
      </div>
      <div className="reference-scroll">
        {cast.map((entity) => (
          <ReferenceCharacter
            key={entity.id}
            entity={entity}
            selected={selected}
            onToggle={onToggle}
          />
        ))}
        {locations.map((entity) => (
          <ReferenceLocation
            key={entity.id}
            entity={entity}
            selected={selected}
            onToggle={onToggle}
          />
        ))}
        {assets.filter((asset) => asset.tipo === 'imagem').map((asset) => (
          <ReferenceAssetCard key={asset.id} asset={asset} selected={selected} onToggle={onToggle} />
        ))}
        {!cast.length && !locations.length && !assets.some((asset) => asset.tipo === 'imagem') && (
          <div className="reference-empty">
            <Users size={17} /> Cadastre elenco ou locações para montar
            referências.
          </div>
        )}
      </div>
      <div className="reference-bottom">
        {showAnchors && <label className="check-label">
          <input
            type="checkbox"
            checked={includeAnchors}
            onChange={(event) => onAnchors(event.target.checked)}
          />{" "}
          Inserir prompts-âncora no texto
        </label>}
        {allocated.length > 0 && (
          <div className="allocated-slots">
            {allocated.map((ref) => (
              <span key={ref.slot}>
                <b>{ref.slot}</b>
                {ref.nome}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ReferenceAssetCard({ asset, selected, onToggle }: { asset: Ativo; selected: ReferenciaEscolhida[]; onToggle: (ref: ReferenciaEscolhida) => void }) {
  const active = selected.some((item) => item.tipo === 'ativo' && item.id === asset.id)
  return <div className={`reference-card ${active ? 'chosen' : ''}`} draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('application/x-novela-ref', JSON.stringify({ tipo: 'ativo', id: asset.id })) }}>
    <button className="reference-photo" onClick={() => onToggle({ tipo: 'ativo', id: asset.id })}>
      <div className="entity-thumb" style={{ backgroundImage: `url("${mediaUrl(asset.relative_path)}")` }} />
      <span className="slot-badge">{active ? selected.findIndex((item) => item.tipo === 'ativo' && item.id === asset.id) + 1 : <Plus size={11} />}</span>
    </button>
    <div className="reference-info"><b>{asset.nome}</b><small>Imagem salva</small></div>
  </div>
}

export function ReferenceCharacter({
  entity,
  selected,
  onToggle,
}: {
  entity: Entidade;
  selected: ReferenciaEscolhida[];
  onToggle: (ref: ReferenciaEscolhida) => void;
}) {
  const photos = entity.fotos as Record<string, string>;
  const [angle, setAngle] = useState<Angulo>(
    photos.close ? "close" : angles.find((item) => photos[item]) || "close",
  );
  const active = selected.some(
    (item) =>
      item.tipo === "elenco" && item.id === entity.id && item.angulo === angle,
  );
  return (
    <div className={`reference-card ${active ? "chosen" : ""}`} draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData("application/x-novela-ref", JSON.stringify({ tipo: "elenco", id: entity.id, angulo: angle })); }}>
      <button
        className="reference-photo"
        onClick={() =>
          onToggle({ tipo: "elenco", id: entity.id, angulo: angle })
        }
      >
        {photos[angle] ? (
          <div
            className="entity-thumb"
            style={{ backgroundImage: `url("${mediaUrl(photos[angle])}")` }}
          />
        ) : (
          <Users size={18} />
        )}
        <span className="slot-badge">
          {active ? (
            selected.findIndex(
              (item) => item.id === entity.id && item.angulo === angle,
            ) + 1
          ) : (
            <Plus size={11} />
          )}
        </span>
      </button>
      <div className="reference-info">
        <b>{entity.nome}</b>
        <select
          value={angle}
          onChange={(event) => setAngle(event.target.value as Angulo)}
          aria-label={`Ângulo de ${entity.nome}`}
        >
          {angles.map((item) => (
            <option key={item} value={item} disabled={!photos[item]}>
              {angleLabels[item]}
              {!photos[item] ? " · sem foto" : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function ReferenceLocation({
  entity,
  selected,
  onToggle,
}: {
  entity: Entidade;
  selected: ReferenciaEscolhida[];
  onToggle: (ref: ReferenciaEscolhida) => void;
}) {
  const photos = entity.fotos as string[];
  const [index, setIndex] = useState(0);
  const active = selected.some(
    (item) =>
      item.tipo === "locacao" &&
      item.id === entity.id &&
      (item.indice_foto || 0) === index,
  );
  return (
    <div className={`reference-card ${active ? "chosen" : ""}`} draggable onDragStart={(event) => { event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData("application/x-novela-ref", JSON.stringify({ tipo: "locacao", id: entity.id, indice_foto: index })); }}>
      <button
        className="reference-photo location-photo"
        onClick={() =>
          onToggle({ tipo: "locacao", id: entity.id, indice_foto: index })
        }
      >
        {photos.length ? (
          <div
            className="entity-thumb place-thumb"
            style={{ backgroundImage: `url("${mediaUrl(photos[index])}")` }}
          />
        ) : (
          <Film size={18} />
        )}
        <span className="slot-badge">
          {active ? (
            selected.findIndex(
              (item) => item.id === entity.id && item.indice_foto === index,
            ) + 1
          ) : (
            <Plus size={11} />
          )}
        </span>
      </button>
      <div className="reference-info">
        <b>{entity.nome}</b>
        <select
          value={index}
          onChange={(event) => setIndex(Number(event.target.value))}
          aria-label={`Foto de ${entity.nome}`}
        >
          <option value={0} disabled={!photos.length}>
            {photos.length ? "Ref. 01" : "Sem foto"}
          </option>
          {photos.slice(1).map((_, photoIndex) => (
            <option key={photoIndex + 1} value={photoIndex + 1}>
              Ref. {String(photoIndex + 2).padStart(2, "0")}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}


