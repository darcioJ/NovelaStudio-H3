import type {
  Ativo,
  CalculoFrames,
  ConcatResult,
  Entidade,
  HealthResponse,
  ModoWorkflow,
  QueueJob,
  ReferenciaAlocada,
  ReferenciaEscolhida,
  StudioConfig,
  TakeRoteiro,
  TakeSalvo,
  WorkflowConfig,
} from '../types'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`./api${path}`, init)
  const contentType = response.headers.get('content-type') || ''
  const payload: unknown = contentType.includes('application/json') ? await response.json() : await response.text()
  if (!response.ok) {
    const body = payload as { detail?: string }
    throw new Error(body?.detail || `Falha na solicitação (${response.status}).`)
  }
  return payload as T
}

const json = (value: unknown, method = 'POST'): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(value),
})

export const api = {
  health: () => request<HealthResponse>('/health'),
  freeVram: () => request<{ status: string; mensagem: string }>('/comfyui/free', { method: 'POST' }),
  cast: () => request<Entidade[]>('/cast'),
  locations: () => request<Entidade[]>('/locations'),
  assets: () => request<Ativo[]>('/assets'),
  uploadAsset: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<Ativo>('/assets', { method: 'POST', body: form })
  },
  deleteAsset: (id: string) => request<{ removido: boolean }>(`/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  prepareAssetAudio: (id: string) =>
    request<{ nome_comfyui: string }>(`/assets/${encodeURIComponent(id)}/prepare-audio`, { method: 'POST' }),
  takes: () => request<TakeSalvo[]>('/takes'),
  queueList: () => request<QueueJob[]>('/queue'),
  enqueueJob: (payload: Record<string, unknown>) => request<QueueJob>('/queue', json(payload)),
  cancelJob: (jobId: string) => request<QueueJob>(`/queue/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }),
  workflow: (modo: ModoWorkflow) =>
    request<{ workflow: WorkflowConfig['workflow']; bindings: WorkflowConfig['bindings']; origem: string }>(
      `/workflows/${modo}`,
    ),
  createCharacter: (nome: string, prompt_ancora_en: string, voice?: string) =>
    request<Entidade>('/cast', json({ nome, prompt_ancora_en, elevenlabs_voice_id: voice || null })),
  updateCharacter: (id: string, nome: string, prompt_ancora_en: string, voice?: string) =>
    request<Entidade>(`/cast/${encodeURIComponent(id)}`, json({ nome, prompt_ancora_en, elevenlabs_voice_id: voice || null }, 'PUT')),
  deleteCharacter: (id: string) => request<{ removido: boolean }>(`/cast/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createLocation: (nome: string, prompt_ancora_en: string) =>
    request<Entidade>('/locations', json({ nome, prompt_ancora_en })),
  updateLocation: (id: string, nome: string, prompt_ancora_en: string) =>
    request<Entidade>(`/locations/${encodeURIComponent(id)}`, json({ nome, prompt_ancora_en }, 'PUT')),
  deleteLocation: (id: string) => request<{ removido: boolean }>(`/locations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  upload: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<{ arquivo_local: string; nome_comfyui: string; subfolder_comfyui: string }>('/media/upload', {
      method: 'POST',
      body: form,
    })
  },
  uploadCharacterPhoto: (id: string, angle: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<Entidade>(`/cast/${encodeURIComponent(id)}/photos/${angle}`, { method: 'PUT', body: form })
  },
  deleteCharacterPhoto: (id: string, angle: string) =>
    request<Entidade>(`/cast/${encodeURIComponent(id)}/photos/${angle}`, { method: 'DELETE' }),
  uploadLocationPhoto: (id: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<Entidade>(`/locations/${encodeURIComponent(id)}/photos`, { method: 'POST', body: form })
  },
  deleteLocationPhoto: (id: string, index: number) =>
    request<Entidade>(`/locations/${encodeURIComponent(id)}/photos/${index}`, { method: 'DELETE' }),
  allocate: (referencias: ReferenciaEscolhida[], prompt = '', incluir_ancoras = false) =>
    request<{ referencias: ReferenciaAlocada[]; prompt: string }>('/references/allocate', json({ referencias, prompt, incluir_ancoras })),
  frames: (audio_path: string, fps?: number, margem_respiro_s?: number) =>
    request<CalculoFrames>('/audio/frames', json({ audio_path, fps, margem_respiro_s })),
  optimize: (prompt_original: string, contexto = '') =>
    request<{ prompt_original: string; prompt_otimizado: string; avisos: string[]; tags_preservadas: string[]; elementos_omitidos?: string[] }>(
      '/director/optimize-prompt',
      json({ prompt_original, contexto }),
    ),
  breakScene: (descricao: string, entidades: unknown[], resolucao: string, aspect_ratio: string) =>
    request<{ takes: TakeRoteiro[]; enfileirado: false; requer_aprovacao: true }>(
      '/director/break-scene',
      json({ descricao, entidades, resolucao, aspect_ratio }),
    ),
  config: () => request<StudioConfig>('/config'),
  saveConfig: (payload: {
    gemini_api_key?: string
    elevenlabs_api_key?: string
    wan3_api_key?: string
    kling_api_key?: string
    default_fps?: number
    default_breathing_room_s?: number
  }) => request<StudioConfig>('/config', json(payload, 'PUT')),
  eleven: (payload: {
    modo: 'tts' | 'sts'
    personagem_id?: string
    voice_id?: string
    texto?: string
    audio_path?: string
    fps?: number
    margem_respiro_s?: number
  }) =>
    request<{ arquivo_local: string; nome_comfyui: string; metadados: CalculoFrames & { voice_id: string; texto?: string } }>(
      '/elevenlabs/audio',
      json(payload),
    ),
  continueFrame: (video_path: string) =>
    request<{ arquivo_local: string; nome: string; nome_comfyui?: string; subfolder_comfyui?: string }>(
      '/continuity/last-frame',
      json({ video_path }),
    ),
  concatScene: (capitulo: number, cena: number, resolucao: string, aspect_ratio: '16:9' | '9:16', fps = 24) =>
    request<ConcatResult>(`/scenes/${capitulo}/${cena}/concat`, json({ resolucao, aspect_ratio, fps })),
}

export function wsQueueUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const basePath = window.location.pathname.replace(/\/+$/, '')
  return `${protocol}//${window.location.host}${basePath}/ws/queue`
}

export function mediaUrl(relativePath: string): string {
  return `./api/files/${relativePath.split('/').map(encodeURIComponent).join('/')}`
}

export function takeDownloadUrl(takeId: string): string {
  return `./api/takes/${encodeURIComponent(takeId)}/download`
}

export function sceneZipUrl(capitulo: number, cena: number): string {
  return `./api/scenes/${capitulo}/${cena}/zip`
}
