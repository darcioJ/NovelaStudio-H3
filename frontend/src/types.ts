export type Aba = 'i2v' | 'omni' | 'diretor' | 'imagem' | 'biblioteca' | 'configuracoes'
export type Angulo = 'close' | 'frente' | 'perfil' | 'costas'
export type TipoReferencia = 'elenco' | 'locacao' | 'ativo'
export type ModoWorkflow = 'i2v' | 'omni' | 't2v' | 'image'
export type ProvedorVideo = 'comfyui_local' | 'wan3' | 'kling'

export interface Entidade {
  id: string
  slug: string
  nome: string
  prompt_ancora_en: string
  fotos: Record<string, string> | string[]
  elevenlabs_voice_id?: string | null
}

export interface Ativo {
  id: string
  nome: string
  tipo: 'imagem' | 'audio' | 'video'
  relative_path: string
  mime_type: string
  tamanho_bytes: number
  comfy_name?: string | null
  descricao: string
  criado_em: string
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
  frames_brutos?: number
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
  provider?: string
  audio_path?: string | null
  prompt_original?: string
  prompt_usado?: string
  seed?: number | null
  criado_em: string
}

export interface ImagemGerada {
  id: string
  capitulo: number
  cena: number
  relative_path: string
  arquivo_local: string
  prompt_original?: string
  prompt_usado?: string
  seed?: number | null
  criado_em: string
}

export interface QueueJob {
  id: string
  status: 'pendente' | 'executando' | 'concluido' | 'erro' | 'cancelado'
  modo: ModoWorkflow
  provider: ProvedorVideo
  titulo: string
  progresso: number
  mensagem?: string | null
  capitulo: number
  cena: number
  seed?: number | null
  take?: TakeSalvo | null
  imagem?: ImagemGerada | null
  criado_em: string
  atualizado_em: string
}

export interface SecretState {
  configured: boolean
  mascara: string | null
}

export interface StudioConfig {
  gemini_api_key: SecretState
  elevenlabs_api_key: SecretState
  wan3_api_key: SecretState
  kling_api_key: SecretState
  gemini_model: string
  default_fps: number
  default_breathing_room_s: number
  cloud_providers: Record<string, { configured: boolean }>
}

export interface VramInfo {
  name?: string
  usedGb: number
  totalGb: number
  freeGb: number
}

export interface HealthResponse {
  status: string
  comfyui: string
  storage_root?: string
  erro?: string
  system_stats?: {
    devices?: Array<{
      name?: string
      vram_total?: number
      vram_free?: number
    }>
  }
}

export interface ConcatResult {
  capitulo: number
  cena: number
  takes_unidos: number
  output_video_path: string
  download_url: string
}

export interface QueueSocketEvent {
  tipo?: string
  job_id?: string
  status?: QueueJob['status'] | 'conectado'
  modo?: ModoWorkflow
  titulo?: string
  progresso?: number
  mensagem?: string
  take?: TakeSalvo | null
  imagem?: ImagemGerada | null
}
