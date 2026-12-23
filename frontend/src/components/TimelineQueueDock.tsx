import {
  Activity,
  Aperture,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  FolderArchive,
  Layers,
  LoaderCircle,
  Move,
  Play,
  RefreshCw,
  Settings2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { sceneZipUrl } from '../services/api'
import type { QueueJob, TakeSalvo } from '../types'
import { TimelineTake } from './TakeCards'
import { formatSeconds } from './formatters'

type Props = {
  capitulo: number
  cena: number
  aspectRatio: '16:9' | '9:16'
  resolucao: string
  duracaoLabel: string
  movimento: string
  muted: boolean
  wsOnline: boolean
  jobs: QueueJob[]
  takes: TakeSalvo[]
  selectedTake: TakeSalvo | null
  concatBusy: boolean
  onToggleMute: () => void
  onSelectTake: (take: TakeSalvo) => void
  onContinueFrom: (take: TakeSalvo) => void
  onRegenerate: (take: TakeSalvo, sameSeed: boolean) => void
  onCancelJob: (jobId: string) => void
  onConcatScene: () => void
  onOpenWorkflow: () => void
}

export default function TimelineQueueDock({
  capitulo,
  cena,
  aspectRatio,
  resolucao,
  duracaoLabel,
  movimento,
  muted,
  wsOnline,
  jobs,
  takes,
  selectedTake,
  concatBusy,
  onToggleMute,
  onSelectTake,
  onContinueFrom,
  onRegenerate,
  onCancelJob,
  onConcatScene,
  onOpenWorkflow,
}: Props) {
  const activeJob = jobs.find((job) => job.status === 'executando')
  const visibleJobs = jobs.filter((job) => job.status === 'pendente' || job.status === 'executando' || job.status === 'erro').slice(0, 6)
  const pendingCount = jobs.filter((job) => job.status === 'pendente' || job.status === 'executando').length
  const sceneTakesCount = takes.filter((t) => t.capitulo === capitulo && t.cena === cena).length

  const currentIdx = selectedTake ? takes.findIndex((item) => item.id === selectedTake.id) : -1
  const prevTake = currentIdx >= 0 ? takes[currentIdx + 1] : takes[1]
  const nextTake = currentIdx > 0 ? takes[currentIdx - 1] : takes[0]

  return (
    <section className="timeline-dock" aria-label="Timeline, fila e galeria">
      <div className="timeline-topline">
        <div className="timeline-title">
          <div className="timeline-icon">
            <Activity size={16} />
          </div>
          <div>
            <b>Timeline, Fila & Galeria</b>
            <span>{pendingCount ? `${pendingCount} job(s) na fila` : `${takes.length} take(s) salvo(s)`}</span>
          </div>
        </div>
        <div className={`timeline-live ${wsOnline ? 'connected' : ''}`}>
          <i />
          {wsOnline ? 'FILA AO VIVO' : 'WS RECONECTANDO'}
        </div>
      </div>

      {activeJob && (
        <div className="timeline-progress">
          <div>
            <LoaderCircle className="spin" size={14} />
            <b>{activeJob.titulo}</b>
            <span>{activeJob.progresso || 5}%</span>
            <button className="icon-button tiny danger-hover" title="Interromper take atual" onClick={() => onCancelJob(activeJob.id)}>
              <X size={12} />
            </button>
          </div>
          <div className="timeline-progress-track">
            <i style={{ width: `${activeJob.progresso || 5}%` }} />
          </div>
        </div>
      )}

      {visibleJobs.length > 0 && (
        <div className="queue-chips">
          {visibleJobs.map((job) => (
            <span className={`queue-chip ${job.status}`} key={job.id} title={job.mensagem || job.titulo}>
              {job.status === 'executando' && <LoaderCircle className="spin" size={11} />}
              {job.titulo} · {job.status}
              {(job.status === 'pendente' || job.status === 'executando') && (
                <button title="Cancelar job" onClick={() => onCancelJob(job.id)}>
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="timeline-takes">
        {takes.map((take) => (
          <TimelineTake
            key={take.id}
            take={take}
            selected={selectedTake?.id === take.id}
            onSelect={() => onSelectTake(take)}
            onContinue={() => onContinueFrom(take)}
            onRegenerate={(same) => onRegenerate(take, same)}
          />
        ))}
        {!takes.length && (
          <div className="timeline-empty">
            <Film size={16} /> Seus takes concluídos aparecerão aqui.
          </div>
        )}
      </div>

      <div className="timeline-controls">
        <div className="timeline-playback">
          <button title="Take anterior" disabled={!prevTake} onClick={() => prevTake && onSelectTake(prevTake)}>
            <ChevronLeft size={15} />
          </button>
          <button title={muted ? 'Ativar som' : 'Silenciar'} onClick={onToggleMute}>
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button className="timeline-play" title="Selecionar último take" disabled={!takes[0]} onClick={() => takes[0] && onSelectTake(takes[0])}>
            <Play size={14} fill="currentColor" />
          </button>
          <button title="Próximo take" disabled={!nextTake} onClick={() => nextTake && onSelectTake(nextTake)}>
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="timeline-specs">
          <span>
            <Move size={12} />
            {aspectRatio}
          </span>
          <span>
            <Aperture size={12} />
            {resolucao}
          </span>
          <span>
            <Film size={12} />
            {duracaoLabel}
          </span>
          <span>
            <Sparkles size={12} />
            {movimento === 'medio' ? 'Médio' : movimento}
          </span>
        </div>

        <div className="timeline-actions">
          <button
            title={`Concatenar takes da Cena ${String(cena).padStart(2, '0')} via ffmpeg`}
            disabled={concatBusy || sceneTakesCount === 0}
            onClick={onConcatScene}
          >
            {concatBusy ? <LoaderCircle className="spin" size={14} /> : <Layers size={14} />}
            Concatenar Cena ({sceneTakesCount})
          </button>
          {sceneTakesCount > 0 && (
            <a href={sceneZipUrl(capitulo, cena)} download title="Baixar todos os takes da cena em .zip">
              <FolderArchive size={14} /> ZIP Cena
            </a>
          )}
          {selectedTake && (
            <button onClick={() => onContinueFrom(selectedTake)}>
              <RefreshCw size={14} /> Último frame
            </button>
          )}
          {selectedTake && (
            <a href={`./api/takes/${encodeURIComponent(selectedTake.id)}/download`} download title="Baixar take selecionado">
              <Download size={14} /> MP4
            </a>
          )}
          <button title="Configurar workflow" onClick={onOpenWorkflow}>
            <Settings2 size={14} />
          </button>
        </div>
      </div>
    </section>
  )
}

export { formatSeconds }
