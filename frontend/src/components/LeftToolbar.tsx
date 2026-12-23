import { AudioLines, Move, RotateCcw, Settings2 } from 'lucide-react'

type Props = {
  aspectRatio: '16:9' | '9:16'
  onSilent: () => void
  onToggleRatio: () => void
  onWorkflow: () => void
  onClear: () => void
}

export default function LeftToolbar({ aspectRatio, onSilent, onToggleRatio, onWorkflow, onClear }: Props) {
  return (
    <aside className="tool-rail" aria-label="Ferramentas rápidas">
      <button title="Inserir trava de silêncio completa" onClick={onSilent}>
        <AudioLines size={17} />
        <span>Silêncio</span>
      </button>
      <button title="Alternar proporção 16:9 / 9:16" onClick={onToggleRatio}>
        <Move size={17} />
        <span>{aspectRatio}</span>
      </button>
      <button title="Configurar workflow JSON" onClick={onWorkflow}>
        <Settings2 size={17} />
        <span>Workflow</span>
      </button>
      <button title="Limpar esta cena" onClick={onClear}>
        <RotateCcw size={17} />
        <span>Limpar</span>
      </button>
    </aside>
  )
}
