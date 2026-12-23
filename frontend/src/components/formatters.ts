import { mediaUrl } from '../services/api'
import type { Ativo, Entidade, HealthResponse, ReferenciaEscolhida, VramInfo } from '../types'

export function referencePreview(reference: ReferenciaEscolhida, cast: Entidade[], locations: Entidade[], assets: Ativo[] = []): string {
  if (reference.tipo === 'ativo') {
    const asset = assets.find((item) => item.id === reference.id && item.tipo === 'imagem')
    return asset ? mediaUrl(asset.relative_path) : ''
  }
  if (reference.tipo === 'elenco') {
    const entity = cast.find((item) => item.id === reference.id)
    const photos = entity?.fotos as Record<string, string> | undefined
    const path = photos?.[reference.angulo || 'close'] || Object.values(photos || {})[0]
    return path ? mediaUrl(path) : ''
  }
  const entity = locations.find((item) => item.id === reference.id)
  const photos = entity?.fotos as string[] | undefined
  const path = photos?.[reference.indice_foto || 0]
  return path ? mediaUrl(path) : ''
}

export function formatSeconds(value: number): string {
  const mins = Math.floor(value / 60)
  const secs = String(Math.floor(value % 60)).padStart(2, '0')
  const tenths = value % 1 ? `.${String(Math.round((value % 1) * 10))}` : ''
  return `${mins}:${secs}${tenths}`
}

export function resolutionDimensions(resolution: string, ratio: '16:9' | '9:16'): [number, number] {
  const sizes: Record<string, [number, number]> = {
    '480p': [864, 480],
    '720p': [1280, 704],
    '1080p': [1920, 1088],
  }
  const dimensions = sizes[resolution] || sizes['720p']
  return ratio === '9:16' ? [dimensions[1], dimensions[0]] : dimensions
}

export function extractVram(health: HealthResponse | null): VramInfo | null {
  const device = health?.system_stats?.devices?.[0]
  if (!device || !device.vram_total) return null
  const gb = 1024 ** 3
  const totalGb = device.vram_total / gb
  const freeGb = (device.vram_free ?? 0) / gb
  return {
    name: device.name,
    totalGb,
    freeGb,
    usedGb: Math.max(0, totalGb - freeGb),
  }
}

export function alignH3Frames(frames: number): number {
  if (frames < 1) return 5
  return 5 + 17 * Math.max(0, Math.floor((frames - 5 + 16) / 17))
}

export function estimateManualFrames(seconds: number, fps = 24): number {
  return alignH3Frames(Math.round(fps * Math.max(0.5, seconds)) + 1)
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Algo deu errado. Tente novamente.'
}
