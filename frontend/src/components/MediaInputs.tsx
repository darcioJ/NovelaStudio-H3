import { useRef, useState } from "react";
import { Check, ImagePlus, Upload } from "lucide-react";
import type { ReferenciaEscolhida } from "../types";

export function DropSurface({
  className,
  accept,
  browse = true,
  inputId,
  onFile,
  onReference,
  children,
}: {
  className: string;
  accept: string;
  browse?: boolean;
  inputId?: string;
  onFile: (file: File) => void;
  onReference?: (reference: ReferenciaEscolhida) => void;
  children: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={`${className} ${dragging ? "is-dragging" : ""}`}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDragging(true); }}
      onDragLeave={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault(); setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) { onFile(file); return; }
        const serialized = event.dataTransfer.getData("application/x-novela-ref");
        if (serialized && onReference) {
          try { onReference(JSON.parse(serialized) as ReferenciaEscolhida); } catch { /* ignora referência inválida */ }
        }
      }}
      onClick={browse ? () => inputRef.current?.click() : undefined}
    >
      <input
        ref={inputRef}
        id={inputId}
        className="drop-input"
        type="file"
        accept={accept}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => { const file = event.target.files?.[0]; if (file) onFile(file); event.target.value = ""; }}
      />
      {children}
      {dragging && <div className="drop-feedback"><Upload size={17} /> Solte para adicionar à cena</div>}
    </div>
  );
}

export function FrameUpload({
  label,
  description,
  current,
  onChange,
  active,
  onActivate,
}: {
  label: string;
  description: string;
  current: string;
  onChange: (file?: File) => void;
  active: boolean;
  onActivate: () => void;
}) {
  return (
    <DropSurface className={`frame-upload ${current ? "has-frame" : ""} ${active ? "frame-active" : ""}`} accept="image/png,image/jpeg,image/webp" onFile={onChange}>
      <button className="frame-activate" title={`Selecionar ${label.toLowerCase()} e enviar imagem`} onClick={() => onActivate()}>
        <div className="frame-art">
          {current.startsWith("blob:") || current.startsWith("http") || current.startsWith("./") ? <img src={current} alt={label} /> : <div className="frame-placeholder">{current ? <Check size={20} /> : <ImagePlus size={20} />}<span>{current ? "Imagem pronta no ComfyUI" : "Solte ou clique para buscar"}</span></div>}
          <div className="frame-index">{current ? "CARREGADO" : "FRAME · OPCIONAL"}</div>
        </div>
        <div className="frame-caption"><div><b>{label}</b><span>{description}</span></div><Upload size={14} /></div>
      </button>
    </DropSurface>
  );
}

export function FieldSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <label className="select-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, title]) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
      </select>
    </label>
  );
}


