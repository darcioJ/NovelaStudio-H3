import { AudioLines, Check, CircleHelp, Cloud, Cpu, KeyRound, LoaderCircle, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import type { StudioConfig, VramInfo } from '../types'

type Props = {
  config: StudioConfig | null
  geminiKey: string
  elevenKey: string
  wan3Key: string
  klingKey: string
  defaultFps: number
  defaultBreathing: number
  onGeminiKeyChange: (value: string) => void
  onElevenKeyChange: (value: string) => void
  onWan3KeyChange: (value: string) => void
  onKlingKeyChange: (value: string) => void
  onDefaultFpsChange: (value: number) => void
  onDefaultBreathingChange: (value: number) => void
  online: boolean
  wsOnline: boolean
  vram: VramInfo | null
  pendingCount: number
  saving: boolean
  freeing: boolean
  onSave: () => void
  onFreeVram: () => void
}

export default function SettingsView({
  config,
  geminiKey,
  elevenKey,
  wan3Key,
  klingKey,
  defaultFps,
  defaultBreathing,
  onGeminiKeyChange,
  onElevenKeyChange,
  onWan3KeyChange,
  onKlingKeyChange,
  onDefaultFpsChange,
  onDefaultBreathingChange,
  online,
  wsOnline,
  vram,
  pendingCount,
  saving,
  freeing,
  onSave,
  onFreeVram,
}: Props) {
  return (
    <main className="secondary-workspace">
      <div className="workspace-heading glass-heading">
        <div>
          <p className="eyebrow">ACESSO, PADRÕES E SEGURANÇA</p>
          <h1>Configurações</h1>
        </div>
        <span className="library-count">Chaves sempre mascaradas</span>
      </div>

      <section className="settings-page">
        <div className="panel-surface settings-form">
          <div className="panel-title-row">
            <div>
              <span className="eyebrow">INTEGRAÇÕES</span>
              <h2>Chaves de API e padrões</h2>
            </div>
            <KeyRound size={21} className="gold-icon" />
          </div>
          <p className="lede">
            As chaves são salvas com permissão restrita em <code>Config/secrets.json</code>. A interface recebe apenas o status e os últimos 4 caracteres mascarados.
          </p>

          <div className="secret-row">
            <div className="secret-icon">
              <Sparkles size={17} />
            </div>
            <label>
              <b>Gemini API</b>
              <span>
                {config?.gemini_model || 'gemini-helium'} ·{' '}
                {config?.gemini_api_key.configured ? `Configurada ${config.gemini_api_key.mascara}` : 'Não configurada'}
              </span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={geminiKey}
              onChange={(event) => onGeminiKeyChange(event.target.value)}
              placeholder="Nova chave Gemini"
            />
          </div>

          <div className="secret-row">
            <div className="secret-icon">
              <AudioLines size={17} />
            </div>
            <label>
              <b>ElevenLabs API</b>
              <span>
                TTS / STS · {config?.elevenlabs_api_key.configured ? `Configurada ${config.elevenlabs_api_key.mascara}` : 'Não configurada'}
              </span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={elevenKey}
              onChange={(event) => onElevenKeyChange(event.target.value)}
              placeholder="Nova chave ElevenLabs"
            />
          </div>

          <div className="secret-row">
            <div className="secret-icon">
              <Cloud size={17} />
            </div>
            <label>
              <b>Wan 3.0 (Fallback opcional)</b>
              <span>{config?.wan3_api_key.configured ? `Configurada ${config.wan3_api_key.mascara}` : 'Não configurada'}</span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={wan3Key}
              onChange={(event) => onWan3KeyChange(event.target.value)}
              placeholder="Nova chave Wan 3.0"
            />
          </div>

          <div className="secret-row">
            <div className="secret-icon">
              <Cloud size={17} />
            </div>
            <label>
              <b>Kling (Fallback opcional)</b>
              <span>{config?.kling_api_key.configured ? `Configurada ${config.kling_api_key.mascara}` : 'Não configurada'}</span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={klingKey}
              onChange={(event) => onKlingKeyChange(event.target.value)}
              placeholder="Nova chave Kling"
            />
          </div>

          <div className="defaults-row">
            <label className="select-field">
              <span>FPS padrão</span>
              <input
                type="number"
                min={12}
                max={60}
                step={1}
                value={defaultFps}
                onChange={(event) => onDefaultFpsChange(Math.max(12, Math.min(60, Number(event.target.value) || 24)))}
              />
            </label>
            <label className="select-field">
              <span>Respiro dramático padrão (segundos)</span>
              <input
                type="number"
                min={0}
                max={5}
                step={0.1}
                value={defaultBreathing}
                onChange={(event) => onDefaultBreathingChange(Math.max(0, Math.min(5, Number(event.target.value) || 0)))}
              />
            </label>
          </div>

          <div className="settings-save-row">
            <span>
              <ShieldCheck size={15} /> Deixe o campo de chave vazio para manter a atual.
            </span>
            <button className="button button-primary" onClick={onSave} disabled={saving}>
              {saving ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}
              Salvar configurações
            </button>
          </div>
        </div>

        <div className="panel-surface runtime-card">
          <span className="eyebrow">MÁQUINA DE PRODUÇÃO</span>
          <h3>Estado do estúdio</h3>

          <div className="runtime-status">
            <i className={online ? 'online' : ''} />
            <div>
              <b>ComfyUI</b>
              <span>{online ? 'Engine local respondendo' : 'Sem conexão com o engine'}</span>
            </div>
          </div>

          <div className="runtime-status">
            <i className={wsOnline ? 'online' : ''} />
            <div>
              <b>Canal de fila</b>
              <span>{wsOnline ? 'Atualização ao vivo conectada' : 'Reconectando automaticamente'}</span>
            </div>
          </div>

          <div className="runtime-status">
            <i className={pendingCount ? 'busy' : 'online'} />
            <div>
              <b>Fila sequencial</b>
              <span>{pendingCount ? `${pendingCount} job(s) pendente(s)/ativo(s)` : 'Sem trabalhos ativos'}</span>
            </div>
          </div>

          <div className="runtime-status">
            <Cpu size={16} className="gold-icon" />
            <div>
              <b>Memória da GPU (VRAM)</b>
              <span>
                {vram
                  ? `${vram.usedGb.toFixed(1)} GB em uso · ${vram.freeGb.toFixed(1)} GB livres de ${vram.totalGb.toFixed(1)} GB`
                  : 'Estatísticas indisponíveis (ComfyUI offline)'}
              </span>
            </div>
          </div>

          <button className="button button-secondary" style={{ width: '100%', marginTop: 10 }} disabled={!online || freeing} onClick={onFreeVram}>
            {freeing ? <LoaderCircle className="spin" size={15} /> : <Trash2 size={15} />}
            Liberar VRAM agora (/free)
          </button>

          <div className="colab-reminder">
            <CircleHelp size={17} />
            <span>
              Ao finalizar no Google Colab, aguarde o término do take atual, confira o Drive e use{' '}
              <b>Runtime → Disconnect and delete runtime</b>.
            </span>
          </div>
        </div>
      </section>
    </main>
  )
}
