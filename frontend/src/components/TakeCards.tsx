import { Aperture, ArrowDown, ArrowUp, Download, MoreHorizontal, Play, RefreshCw, Send, Sparkles, Trash2 } from 'lucide-react'
import { mediaUrl, takeDownloadUrl } from '../services/api'
import type { TakeRoteiro, TakeSalvo } from '../types'

export function SceneCard({
  take,
  canMoveUp,
  canMoveDown,
  onChange,
  onMove,
  onRemove,
  onEnqueue,
}: {
  take: TakeRoteiro
  canMoveUp: boolean
  canMoveDown: boolean
  onChange: (take: TakeRoteiro) => void
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
  onEnqueue: () => void
}) {
  return (
    <article className="scene-card">
      <div className="scene-card-top">
        <span className="take-number">TAKE {String(take.ordem).padStart(2, '0')}</span>
        <span className="workflow-tag">{take.tipo_workflow.replaceAll('_', ' ')}</span>
        <button className="icon-button tiny" disabled={!canMoveUp} onClick={() => onMove(-1)} title="Mover para cima">
          <ArrowUp size={13} />
        </button>
        <button className="icon-button tiny" disabled={!canMoveDown} onClick={() => onMove(1)} title="Mover para baixo">
          <ArrowDown size={13} />
        </button>
        <button className="icon-button tiny danger-hover" onClick={onRemove} title="Remover take">
          <Trash2 size={13} />
        </button>
        <button className="icon-button tiny" onClick={onEnqueue} title="Enviar take revisado para a fila">
          <Send size={13} />
        </button>
      </div>
      <input
        className="scene-title-input"
        value={take.titulo}
        onChange={(event) => onChange({ ...take, titulo: event.target.value })}
      />
      <textarea
        value={take.prompt_visual}
        rows={4}
        onChange={(event) => onChange({ ...take, prompt_visual: event.target.value })}
      />
      <div className="scene-card-meta">
        <span>
          {take.movimento} · ~{take.duracao_estimada_s}s
        </span>
        {take.fala_ptbr && <span className="dialogue-preview">“{take.fala_ptbr}”</span>}
      </div>
      {take.referencias_sugeridas.length > 0 && (
        <div className="scene-ref-row">
          {take.referencias_sugeridas.map((ref) => (
            <span key={ref}>{ref}</span>
          ))}
        </div>
      )}
    </article>
  )
}

export function TimelineTake({
  take,
  selected,
  onSelect,
  onContinue,
  onRegenerate,
}: {
  take: TakeSalvo
  selected: boolean
  onSelect: () => void
  onContinue: () => void
  onRegenerate: (same: boolean) => void
}) {
  return (
    <article className={`timeline-take ${selected ? 'take-selected' : ''}`}>
      <button className="timeline-thumb" onClick={onSelect} title={`Abrir Cap. ${take.capitulo} · Cena ${take.cena} · Take ${String(take.take).padStart(2, '0')}`}>
        <video src={mediaUrl(take.output_video_path)} preload="metadata" muted playsInline />
        <span>
          <Play size={12} fill="currentColor" />
          C{take.cena} · T{String(take.take).padStart(2, '0')}
        </span>
      </button>
      <div className="timeline-take-foot">
        <div>
          <b>Take {String(take.take).padStart(2, '0')}</b>
          <small>#{take.seed ?? '—'}</small>
        </div>
        <details className="take-actions-menu">
          <summary aria-label="Ações do take">
            <MoreHorizontal size={15} />
          </summary>
          <div>
            <button onClick={onContinue}>
              <RefreshCw size={13} /> Continuar do último frame
            </button>
            <button onClick={() => onRegenerate(true)}>
              <Aperture size={13} /> Regerar (mesma seed)
            </button>
            <button onClick={() => onRegenerate(false)}>
              <Sparkles size={13} /> Regerar (nova seed)
            </button>
            <a href={takeDownloadUrl(take.id)} download>
              <Download size={13} /> Baixar .mp4
            </a>
          </div>
        </details>
      </div>
    </article>
  )
}
