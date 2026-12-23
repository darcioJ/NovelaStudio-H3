import { BookOpen, Film, LoaderCircle, Send, ShieldCheck, Sparkles } from 'lucide-react'
import { SceneCard } from './TakeCards'
import type { TakeRoteiro } from '../types'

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
