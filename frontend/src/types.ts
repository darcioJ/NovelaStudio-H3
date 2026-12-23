export type Aba = 'i2v' | 'omni' | 'diretor' | 'biblioteca' | 'configuracoes'
export type Angulo = 'close' | 'frente' | 'perfil' | 'costas'
export type TipoReferencia = 'elenco' | 'locacao'

export interface Entidade {
  id: string
  slug: string
  nome: string
  prompt_ancora_en: string
  fotos: Record<string, string> | string[]
  elevenlabs_voice_id?: string | null
}

export interface ReferenciaEscolhida {
  tipo: TipoReferencia
  id: string
  angulo?: Angulo
  indice_foto?: number
}

export interface ReferenciaAlocada {
  slot: string
  origem: TipoReferencia | 'upload'
  entity_id: string
  nome: string
  angulo?: string | null
  indice_foto?: number | null
  path: string
  prompt_ancora_en: string
  comfy_valor?: string
}

export interface Mapeamento {
  node_id: string
  input_name: string
}

export interface WorkflowConfig {
  workflow: Record<string, { class_type: string; inputs: Record<string, unknown> }>
  bindings: Record<string, Mapeamento>
}

export interface CalculoFrames {
  duracao_audio_s: number
  margem_respiro_s: number
  segundos_totais: number
  fps: number
  total_frames: number
}

export interface TakeRoteiro {
  ordem: number
  tipo_workflow: 'I2V_FirstFrame' | 'I2V_FirstLastFrame' | 'Omni_Ref2VA_Audio' | 'Text2Video'
  titulo: string
  prompt_visual: string
  fala_ptbr?: string | null
  personagem_falante?: string | null
  referencias_sugeridas: string[]
  movimento: 'fixo/guan' | 'baixo' | 'medio' | 'alto'
  duracao_estimada_s: number
}

export interface TakeSalvo {
  id: string
  capitulo: number
  cena: number
  take: number
  output_video_path: string
  workflow?: string
  audio_path?: string | null
  prompt_original?: string
  prompt_usado?: string
  seed?: number | null
  criado_em: string
}

export interface TrabalhoFila {
  id: string
  titulo: string
  status: 'pendente' | 'executando' | 'concluido' | 'erro'
  mensagem?: string
  take?: TakeSalvo
  progresso?: number
  request?: Record<string, unknown>
}
