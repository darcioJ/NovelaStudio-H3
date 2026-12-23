import { Film, LoaderCircle, Mic2, Pencil, Plus, ShieldCheck, Trash2, Users, X } from 'lucide-react'
import { useState } from 'react'
import { mediaUrl } from '../services/api'
import type { Angulo, Ativo, Entidade } from '../types'

const angles: Angulo[] = ['close', 'frente', 'perfil', 'costas']
const angleLabels: Record<Angulo, string> = { close: 'Close', frente: 'Frente', perfil: 'Perfil', costas: 'Costas' }

type Props = {
  count: number
  cast: Entidade[]
  locations: Entidade[]
  assets: Ativo[]
  kind: 'character' | 'location'
  setKind: (kind: 'character' | 'location') => void
  editing: Entidade | null
  name: string
  setName: (value: string) => void
  anchor: string
  setAnchor: (value: string) => void
  voiceId: string
  setVoiceId: (value: string) => void
  saving: boolean
  onSave: () => void
  onEdit: (item: Entidade, kind: 'character' | 'location') => void
  onCancel: () => void
  onDelete: (item: Entidade, kind: 'character' | 'location') => void
  onUploadAngle: (id: string, angle: Angulo, file?: File) => void
  onDeleteAngle: (id: string, angle: Angulo) => void
  onUploadPlace: (id: string, file?: File) => void
  onDeletePlacePhoto: (id: string, index: number) => void
  onUploadAsset: (file: File) => void
  onDeleteAsset: (id: string) => void
}

export default function CastLibraryView({
  count,
  cast,
  locations,
  assets,
  kind,
  setKind,
  editing,
  name,
  setName,
  anchor,
  setAnchor,
  voiceId,
  setVoiceId,
  saving,
  onSave,
  onEdit,
  onCancel,
  onDelete,
  onUploadAngle,
  onDeleteAngle,
  onUploadPlace,
  onDeletePlacePhoto,
  onUploadAsset,
  onDeleteAsset,
}: Props) {
  const [showAssets, setShowAssets] = useState(false)
  const items = kind === 'character' ? cast : locations
  if (showAssets) {
    return (
      <main className="secondary-workspace">
        <div className="workspace-heading glass-heading">
          <div><p className="eyebrow">ACERVO PERSISTENTE</p><h1>Biblioteca de Ativos</h1></div>
          <span className="library-count">{assets.length} arquivo(s) guardado(s)</span>
        </div>
        <section className="assets-library panel-surface">
          <div className="assets-library-head">
            <div><h2>Imagens, áudios e vídeos</h2><p>Os arquivos ficam em Ativos/ e Áudios/ dentro do armazenamento do projeto.</p></div>
            <label className="button button-primary asset-upload-button"><Plus size={15} /> Adicionar arquivos
              <input type="file" multiple accept="image/png,image/jpeg,image/webp,audio/wav,audio/mpeg,video/mp4,video/quicktime" onChange={(event) => { Array.from(event.target.files || []).forEach(onUploadAsset); event.target.value = '' }} />
            </label>
          </div>
          <div className="asset-kind-tabs"><button onClick={() => setShowAssets(false)}>← Elenco & Locações</button><span>Imagens · Áudios · Vídeos</span></div>
          <div className="asset-library-grid">
            {assets.map((asset) => <article className="asset-library-card" key={asset.id}>
              {asset.tipo === 'imagem' ? <img src={mediaUrl(asset.relative_path)} alt={asset.nome} /> : asset.tipo === 'video' ? <video src={mediaUrl(asset.relative_path)} controls preload="metadata" /> : <div className="asset-audio-preview"><span>ÁUDIO</span><audio src={mediaUrl(asset.relative_path)} controls preload="metadata" /></div>}
              <div className="asset-library-card-foot"><div><b>{asset.nome}</b><small>{asset.tipo} · {(asset.tamanho_bytes / 1024 / 1024).toFixed(1)} MB</small></div><button className="icon-button tiny danger-hover" title={`Remover ${asset.nome}`} onClick={() => onDeleteAsset(asset.id)}><X size={13} /></button></div>
            </article>)}
            {!assets.length && <div className="library-empty"><div><Plus size={20} /></div><b>Nenhum ativo ainda</b><span>Adicione referências visuais, áudios e vídeos para reutilizar nas cenas.</span></div>}
          </div>
        </section>
      </main>
    )
  }
  return (
    <main className="secondary-workspace">
      <div className="workspace-heading glass-heading">
        <div>
          <p className="eyebrow">ACERVO VISUAL</p>
          <h1>Elenco & Locações</h1>
        </div>
        <span className="library-count">{count} fichas cadastradas</span>
      </div>

      <section className="library-layout">
        <div className="library-main">
          <div className="library-switch">
            <button className="library-assets-tab" onClick={() => setShowAssets(true)}>Ativos <span>{assets.length}</span></button>
            <button
              className={kind === 'character' ? 'active' : ''}
              onClick={() => {
                setKind('character')
                onCancel()
              }}
            >
              <Users size={16} /> Elenco <span>{cast.length}</span>
            </button>
            <button
              className={kind === 'location' ? 'active' : ''}
              onClick={() => {
                setKind('location')
                onCancel()
              }}
            >
              <Film size={16} /> Locações <span>{locations.length}</span>
            </button>
          </div>

          <div className="library-grid">
            {items.map((item) => {
              const photoCount = kind === 'character' ? Object.keys(item.fotos || {}).length : (item.fotos as string[]).length
              return (
                <article className="library-card" key={item.id}>
                  <div className="library-card-head">
                    <div className="library-avatar">{kind === 'character' ? <Users size={19} /> : <Film size={19} />}</div>
                    <div>
                      <h3>{item.nome}</h3>
                      <span>
                        {kind === 'character' ? 'PERSONAGEM' : 'CENÁRIO'} · {photoCount} referência(s)
                      </span>
                    </div>
                    <div className="entity-actions">
                      <button className="icon-button tiny" title="Editar" onClick={() => onEdit(item, kind)}>
                        <Pencil size={14} />
                      </button>
                      <button className="icon-button tiny danger-hover" title="Remover" onClick={() => void onDelete(item, kind)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <p className="anchor-preview">{item.prompt_ancora_en}</p>
                  {kind === 'character' ? (
                    <div className="angle-grid">
                      {angles.map((angle) => {
                        const photos = item.fotos as Record<string, string>
                        const path = photos[angle]
                        return (
                          <div className="angle-slot-wrap" key={angle}>
                            <label className={`angle-slot ${path ? 'filled' : ''}`}>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(event) => void onUploadAngle(item.id, angle, event.target.files?.[0])}
                              />
                              {path && <img src={mediaUrl(path)} alt={`${item.nome} ${angle}`} />}
                              {!path && <Plus size={14} />}
                              <span>{angleLabels[angle]}</span>
                            </label>
                            {path && (
                              <button
                                type="button"
                                className="photo-delete-btn"
                                title={`Remover foto ${angleLabels[angle]}`}
                                onClick={() => void onDeleteAngle(item.id, angle)}
                              >
                                <X size={11} />
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="location-photos">
                      {(item.fotos as string[]).map((photo, index) => (
                        <div className="location-photo-chip" key={`${photo}-${index}`}>
                          <img src={mediaUrl(photo)} alt={`${item.nome} ${index + 1}`} />
                          <button
                            type="button"
                            className="photo-delete-btn"
                            title="Remover foto da locação"
                            onClick={() => void onDeletePlacePhoto(item.id, index)}
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                      <label className="add-location-photo">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(event) => void onUploadPlace(item.id, event.target.files?.[0])}
                        />
                        <Plus size={14} /> Foto ampla
                      </label>
                    </div>
                  )}
                  {kind === 'character' && item.elevenlabs_voice_id && (
                    <div className="voice-tag">
                      <Mic2 size={12} /> Voz ElevenLabs · {item.elevenlabs_voice_id}
                    </div>
                  )}
                </article>
              )
            })}
            {!items.length && (
              <div className="library-empty" style={{ gridColumn: '1 / -1' }}>
                <div className="empty-icon">
                  <Users size={22} />
                </div>
                <b>Seu acervo começa aqui</b>
                <span>Cadastre personagens e cenários para manter a continuidade visual.</span>
              </div>
            )}
          </div>
        </div>

        <aside className="panel-surface entity-form">
          <span className="eyebrow">{editing ? 'EDITAR REGISTRO' : 'NOVO REGISTRO'}</span>
          <h2>{editing ? 'Atualize a ficha' : kind === 'character' ? 'Adicionar personagem' : 'Adicionar locação'}</h2>
          <div className="form-tabs">
            <button
              className={kind === 'character' ? 'active' : ''}
              onClick={() => {
                setKind('character')
                onCancel()
              }}
            >
              Personagem
            </button>
            <button
              className={kind === 'location' ? 'active' : ''}
              onClick={() => {
                setKind('location')
                onCancel()
              }}
            >
              Locação
            </button>
          </div>
          <label className="form-field">
            <span>Nome em tela</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={kind === 'character' ? 'Ex.: Alana' : 'Ex.: Estação Central'}
            />
          </label>
          <label className="form-field">
            <span>{kind === 'character' ? 'Descrição física âncora (inglês)' : 'Descrição do cenário (inglês)'}</span>
            <textarea
              value={anchor}
              onChange={(event) => setAnchor(event.target.value)}
              rows={6}
              placeholder={
                kind === 'character'
                  ? 'A young Brazilian woman with warm brown skin, shoulder-length dark curls…'
                  : 'An old coastal train station at dawn, faded teal walls…'
              }
            />
          </label>
          {kind === 'character' && (
            <label className="form-field">
              <span>Voice ID ElevenLabs (opcional)</span>
              <input value={voiceId} onChange={(event) => setVoiceId(event.target.value)} placeholder="Ex.: JBFqnCBsd6RMkjVDRZzb" />
            </label>
          )}
          <div className="form-tip">
            <ShieldCheck size={15} />
            <span>Fotos ficam em Elenco/ ou Locações/ no armazenamento persistente do Drive.</span>
          </div>
          <div className="entity-form-actions">
            <button className="button button-secondary" onClick={onCancel}>
              Limpar
            </button>
            <button className="button button-primary" onClick={onSave} disabled={saving}>
              {saving ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}
              {editing ? 'Salvar alterações' : 'Criar ficha'}
            </button>
          </div>
        </aside>
      </section>
    </main>
  )
}
