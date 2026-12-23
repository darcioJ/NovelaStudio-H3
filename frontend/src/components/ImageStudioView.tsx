import { ImagePlus, Layers3, LoaderCircle, RefreshCw, Settings2, Sparkles } from 'lucide-react'
import { mediaUrl } from '../services/api'
import { FieldSelect } from './MediaInputs'
import type { ImagemGerada } from '../types'

type Props = {
  prompt: string
  setPrompt: (value: string) => void
  resolucao: string
  setResolucao: (value: string) => void
  aspectRatio: '16:9' | '9:16'
  setAspectRatio: (value: '16:9' | '9:16') => void
  seed: number
  onRandomSeed: () => void
  online: boolean
  busy: boolean
  lastImage: ImagemGerada | null
  onGenerate: () => void
  onUseAsFirstFrame: (image: ImagemGerada) => void
  onSendToOmni: (image: ImagemGerada) => void
  onOpenWorkflow: () => void
}

export default function ImageStudioView({
  prompt,
  setPrompt,
  resolucao,
  setResolucao,
  aspectRatio,
  setAspectRatio,
  seed,
  onRandomSeed,
  online,
  busy,
  lastImage,
  onGenerate,
  onUseAsFirstFrame,
  onSendToOmni,
  onOpenWorkflow,
}: Props) {
  return (
    <main className="secondary-workspace">
      <div className="workspace-heading glass-heading">
        <div>
          <p className="eyebrow">MÓDULO AUXILIAR · P-H3-IMAGE / FLUX</p>
          <h1>Imagem sem Censura</h1>
        </div>
        <span className="library-count">Libera VRAM automaticamente (/free)</span>
      </div>

      <section className="image-studio-grid">
        <div className="panel-surface">
          <div className="panel-title-row">
            <div>
              <span className="eyebrow">FRAME DRAMÁTICO</span>
              <h2>Gerar imagem estática</h2>
            </div>
            <ImagePlus className="gold-icon" size={20} />
          </div>
          <p className="lede">
            Use este módulo opcional para criar ou ajustar frames-base antes de enviar para o I2V ou Modo Omni. A troca de perfil descarrega o modelo de vídeo da VRAM automaticamente.
          </p>
          <label className="form-field">
            <span>Prompt da imagem (inglês recomendado)</span>
            <textarea
              rows={6}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Cinematic close-up of a dramatic Brazilian telenovela scene inside a dimly lit mansion library, warm rim light, 35mm film grain…"
            />
          </label>
          <div className="generation-controls">
            <FieldSelect label="Resolução" value={resolucao} onChange={setResolucao} options={['480p', '720p', '1080p'].map((v) => [v, v])} />
            <FieldSelect
              label="Proporção"
              value={aspectRatio}
              onChange={(v) => setAspectRatio(v as '16:9' | '9:16')}
              options={[
                ['16:9', '16:9 (Paisagem)'],
                ['9:16', '9:16 (Vertical)'],
              ]}
            />
          </div>
          <div className="seed-workflow">
            <span>
              Seed <b>{seed}</b>
            </span>
            <button onClick={onRandomSeed} title="Sortear nova seed">
              <RefreshCw size={13} /> Nova seed
            </button>
            <button onClick={onOpenWorkflow}>
              <Settings2 size={13} /> Workflow
            </button>
          </div>
          <button className="button button-primary" style={{ width: '100%', marginTop: 14 }} disabled={!online || busy || !prompt.trim()} onClick={onGenerate}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
            Gerar Frame na Fila
          </button>
        </div>

        <div className="panel-surface">
          <div className="panel-title-row" style={{ marginBottom: 12 }}>
            <div>
              <span className="eyebrow">PRÉ-VISUALIZAÇÃO</span>
              <h2>Última imagem gerada</h2>
            </div>
          </div>
          <div className="image-preview-box">
            {lastImage ? (
              <img src={mediaUrl(lastImage.relative_path)} alt="Frame gerado" />
            ) : (
              <div className="empty-state" style={{ border: 0 }}>
                <div className="empty-icon">
                  <ImagePlus size={22} />
                </div>
                <b>Nenhum frame gerado ainda</b>
                <span>Envie um prompt à fila para visualizar e reutilizar no I2V ou Modo Omni.</span>
              </div>
            )}
          </div>
          {lastImage && (
            <div className="image-action-row">
              <button className="button button-primary" onClick={() => onUseAsFirstFrame(lastImage)}>
                <Sparkles size={14} /> Usar como Frame Inicial (I2V)
              </button>
              <button className="button button-secondary" onClick={() => onSendToOmni(lastImage)}>
                <Layers3 size={14} /> Enviar para Slot Omni
              </button>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
