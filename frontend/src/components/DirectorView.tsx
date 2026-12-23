import { BookOpen, Film, LoaderCircle, Send, ShieldCheck, Sparkles } from 'lucide-react'
import { SceneCard } from './TakeCards'
import { ReferencePicker } from './ReferencePicker'
import type { Ativo, Entidade, ReferenciaEscolhida, TakeRoteiro } from '../types'

type Props = {
  sceneDescription: string
  setSceneDescription: (value: string) => void
  sceneTakes: TakeRoteiro[]
  setSceneTakes: (updater: (items: TakeRoteiro[]) => TakeRoteiro[]) => void
  castCount: number
  locationCount: number
  resolucao: string
  aspectRatio: '16:9' | '9:16'
  busy: boolean
  onPlanScene: () => void
  onSendBatch: () => void
  onEnqueueTake: (take: TakeRoteiro) => void
  cast: Entidade[]
  locations: Entidade[]
  assets: Ativo[]
  selectedReferences: ReferenciaEscolhida[]
  onToggleReference: (ref: ReferenciaEscolhida) => void
  selectedAudioAssetId: string
  onSelectAudioAsset: (id: string) => void
  audioDurationLabel: string
}

export default function DirectorView({
  sceneDescription,
  setSceneDescription,
  sceneTakes,
  setSceneTakes,
  castCount,
  locationCount,
  resolucao,
  aspectRatio,
  busy,
  onPlanScene,
  onSendBatch,
  onEnqueueTake,
  cast,
  locations,
  assets,
  selectedReferences,
  onToggleReference,
  selectedAudioAssetId,
  onSelectAudioAsset,
  audioDurationLabel,
}: Props) {
  function moveTake(index: number, direction: -1 | 1) {
    setSceneTakes((items) => {
      const target = index + direction
      if (target < 0 || target >= items.length) return items
      const next = [...items]
      const temp = next[index]
      next[index] = next[target]
      next[target] = temp
      return next.map((item, idx) => ({ ...item, ordem: idx + 1 }))
    })
  }

  function removeTake(index: number) {
    setSceneTakes((items) => items.filter((_, idx) => idx !== index).map((item, idx) => ({ ...item, ordem: idx + 1 })))
  }

  return (
    <main className="secondary-workspace">
      <div className="workspace-heading glass-heading">
        <div>
          <p className="eyebrow">ROTEIRO · GEMINI</p>
          <h1>Diretor de Cena</h1>
        </div>
        <span className="gemini-tag">gemini-helium</span>
      </div>

      <section className="director-layout">
        <div className="panel-surface director-compose">
          <div className="panel-title-row">
            <div>
              <span className="eyebrow">DECUPAGEM ASSISTIDA</span>
              <h2>Quebre a cena em takes</h2>
            </div>
            <Sparkles className="director-spark" size={20} />
          </div>
          <p className="lede">Descreva a intenção dramática em PT-BR. Revise, reordene ou remova cada plano antes de enviar à fila.</p>
          <textarea
            className="scene-textarea"
            value={sceneDescription}
            onChange={(event) => setSceneDescription(event.target.value)}
            placeholder="Uma estação vazia ao amanhecer. Alana espera por Samir. Quando ele chega, percebe que está ferido…"
            rows={8}
          />
          <div className="director-reference-picker">
            <div className="director-assets-heading"><div><span className="eyebrow">BIBLIOTECA DE ATIVOS</span><b>Referências desta cena · {selectedReferences.length}/9</b></div><span>Escolha imagens que o Gemini pode atribuir aos takes</span></div>
            <ReferencePicker
              cast={cast}
              locations={locations}
              assets={assets}
              selected={selectedReferences}
              onToggle={onToggleReference}
              onAllocate={() => undefined}
              allocated={[]}
              includeAnchors={false}
              onAnchors={() => undefined}
              showAllocation={false}
              showAnchors={false}
            />
          </div>
          <label className="form-field director-audio-field">
            <span>Áudio da biblioteca · opcional para takes Omni</span>
            <select value={selectedAudioAssetId} onChange={(event) => onSelectAudioAsset(event.target.value)}>
              <option value="">Sem áudio de referência</option>
              {assets.filter((asset) => asset.tipo === 'audio').map((asset) => <option key={asset.id} value={asset.id}>{asset.nome}</option>)}
            </select>
            {audioDurationLabel && <small>Duração detectada: {audioDurationLabel}</small>}
          </label>
          <div className="scene-options">
            <div className="scene-chip">
              <span>Elenco e locações</span>
              <b>
                {castCount} personagens · {locationCount} cenários
              </b>
            </div>
            <div className="scene-chip">
              <span>Formato alvo</span>
              <b>
                {resolucao} · {aspectRatio}
              </b>
            </div>
          </div>
          <button className="button button-primary" onClick={onPlanScene} disabled={busy}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <BookOpen size={16} />}
            Planejar takes com Diretor IA
          </button>
          <div className="approval-note">
            <ShieldCheck size={16} />
            <span>A sugestão não entra na fila automaticamente. Edite e aprove os cartões antes da geração.</span>
          </div>
        </div>

        <div className="scene-results">
          <div className="section-heading">
            <div>
              <span className="eyebrow">PRÉ-VISUALIZAÇÃO</span>
              <h3>Decupagem da cena</h3>
            </div>
            {sceneTakes.length > 0 && (
              <button className="button button-secondary" onClick={onSendBatch}>
                <Send size={14} /> Enviar lote para a fila
              </button>
            )}
          </div>
          {sceneTakes.length ? (
            <div className="take-cards">
              {sceneTakes.map((take, index) => (
                <SceneCard
                  key={`${take.ordem}-${index}`}
                  take={take}
                  canMoveUp={index > 0}
                  canMoveDown={index < sceneTakes.length - 1}
                  onChange={(updated) => setSceneTakes((items) => items.map((item, i) => (i === index ? updated : item)))}
                  onMove={(direction) => moveTake(index, direction)}
                  onRemove={() => removeTake(index)}
                  onEnqueue={() => onEnqueueTake(take)}
                />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-icon">
                <Film size={21} />
              </div>
              <b>A cena ainda está vazia</b>
              <span>Os takes revisáveis aparecem aqui, um a um.</span>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
