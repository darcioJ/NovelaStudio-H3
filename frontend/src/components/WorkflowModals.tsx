import { Check, CircleHelp, Plus, Upload, X } from "lucide-react";
import { useState } from "react";
import type { WorkflowConfig } from "../types";
import { errorMessage } from "./formatters";

const mapKeys = ["prompt", "first_frame", "last_frame", "audio", "total_frames", "seed", "fps", "width", "height", "resolution", "aspect_ratio", "movement", ...Array.from({ length: 9 }, (_, i) => `image${i + 1}`)];

export function WorkflowModal({
  mode,
  config,
  onClose,
  onSave,
}: {
  mode: "i2v" | "omni";
  config: WorkflowConfig;
  onClose: () => void;
  onSave: (value: WorkflowConfig) => void;
}) {
  const [workflowText, setWorkflowText] = useState(
    JSON.stringify(config.workflow, null, 2),
  );
  const [bindings, setBindings] = useState<
    Record<string, { node_id: string; input_name: string }>
  >(config.bindings);
  const [key, setKey] = useState("prompt");
  const [node, setNode] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  function save() {
    try {
      const parsed: unknown = JSON.parse(workflowText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("O workflow precisa ser um objeto JSON de nós.");
      if (!Object.keys(bindings).length)
        throw new Error("Adicione pelo menos um mapeamento de campo.");
      onSave({ workflow: parsed as WorkflowConfig["workflow"], bindings });
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function loadFile(file?: File) {
    if (!file) return;
    try {
      setWorkflowText(await file.text());
      setError("");
    } catch {
      setError("Não foi possível ler o arquivo JSON.");
    }
  }
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="modal workflow-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-title"
      >
        <div className="modal-head">
          <div>
            <span className="eyebrow">COMFYUI · {mode.toUpperCase()}</span>
            <h2 id="workflow-title">Configurar workflow</h2>
          </div>
          <button className="icon-button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="modal-intro">
          Importe um workflow exportado em JSON e associe as entradas usadas
          pelo estúdio. O arquivo permanece neste navegador.
        </p>
        <label className="workflow-file button button-secondary">
          <Upload size={15} /> Importar JSON
          <input
            type="file"
            accept=".json,application/json"
            onChange={(event) => void loadFile(event.target.files?.[0])}
          />
        </label>
        <label className="form-field">
          <span>Workflow ComfyUI em JSON</span>
          <textarea
            className="json-editor"
            value={workflowText}
            onChange={(event) => setWorkflowText(event.target.value)}
            rows={10}
            spellCheck={false}
          />
        </label>
        <div className="mapping-builder">
          <b>Mapeamento de entradas</b>
          <div className="mapping-controls">
            <select
              value={key}
              onChange={(event) => setKey(event.target.value)}
            >
              {mapKeys.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <input
              value={node}
              onChange={(event) => setNode(event.target.value)}
              placeholder="ID do nó"
            />
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Nome da entrada"
            />
            <button
              className="icon-button"
              onClick={() => {
                if (!node.trim() || !input.trim()) {
                  setError("Informe ID do nó e nome da entrada.");
                  return;
                }
                setBindings((current) => ({
                  ...current,
                  [key]: { node_id: node.trim(), input_name: input.trim() },
                }));
                setError("");
              }}
              title="Adicionar mapeamento"
            >
              <Plus size={16} />
            </button>
          </div>
          <div className="mapping-list">
            {Object.entries(bindings).map(([name, value]) => (
              <div key={name}>
                <code>{name}</code>
                <span>
                  nó {value.node_id} · {value.input_name}
                </span>
                <button
                  onClick={() =>
                    setBindings((current) => {
                      const next = { ...current };
                      delete next[name];
                      return next;
                    })
                  }
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
        {error && <p className="error-line">{error}</p>}
        <div className="modal-actions">
          <button className="button button-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="button button-primary" onClick={save}>
            <Check size={15} /> Salvar workflow
          </button>
        </div>
      </section>
    </div>
  );
}

export function OptimizationModal({
  original,
  optimized,
  warnings,
  onClose,
  onApply,
}: {
  original: string;
  optimized: string;
  warnings: string[];
  onClose: () => void;
  onApply: () => void;
}) {
  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="modal optimization-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="optimization-title"
      >
        <div className="modal-head">
          <div>
            <span className="eyebrow">DIRETOR IA · PRÉ-VISUALIZAÇÃO</span>
            <h2 id="optimization-title">Revise antes de aplicar</h2>
          </div>
          <button className="icon-button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {warnings.length > 0 && (
          <div className="warning-box">
            <CircleHelp size={17} />
            <div>
              {warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          </div>
        )}
        <div className="diff-grid">
          <article>
            <span>ORIGINAL</span>
            <p>{original}</p>
          </article>
          <article className="optimized-copy">
            <span>OTIMIZADO · SUGESTÃO</span>
            <p>{optimized}</p>
          </article>
        </div>
        <div className="modal-actions">
          <button className="button button-secondary" onClick={onClose}>
            Manter original
          </button>
          <button className="button button-primary" onClick={onApply}>
            <Check size={15} /> Aplicar prompt otimizado
          </button>
        </div>
      </section>
    </div>
  );
}


