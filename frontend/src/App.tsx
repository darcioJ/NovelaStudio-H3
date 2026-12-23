import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Aperture,
  AudioLines,
  ChevronRight,
  Film,
  ImagePlus,
  LoaderCircle,
  Mic2,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import CastLibraryView from './components/CastLibraryView'
import DirectorView from './components/DirectorView'
import ImageStudioView from './components/ImageStudioView'
import LeftToolbar from './components/LeftToolbar'
import { DropSurface, FieldSelect, FrameUpload } from './components/MediaInputs'
import { ReferencePicker } from './components/ReferencePicker'
import SettingsView from './components/SettingsView'
import TimelineQueueDock from './components/TimelineQueueDock'
import TopBar from './components/TopBar'
import { OptimizationModal, WorkflowModal } from './components/WorkflowModals'
import { errorMessage, estimateManualFrames, extractVram, formatSeconds, referencePreview, resolutionDimensions } from './components/formatters'
import { useQueueSocket } from './hooks/useQueueSocket'
import { api, mediaUrl } from './services/api'
import type {
  Aba,
  Angulo,
  Ativo,
  CalculoFrames,
  Entidade,
  HealthResponse,
  ImagemGerada,
  ModoWorkflow,
  ProvedorVideo,
  QueueJob,
  QueueSocketEvent,
  ReferenciaAlocada,
  ReferenciaEscolhida,
  StudioConfig,
  TakeRoteiro,
  TakeSalvo,
  WorkflowConfig,
} from './types'

const SILENT_TAG = '[SILENT FOOTAGE, NO DIALOGUE, LIPS REMAIN CLOSED]'
const blankWorkflow = (): WorkflowConfig => ({ workflow: {}, bindings: {} })
const angleLabels: Record<Angulo, string> = { close: 'Close', frente: 'Frente', perfil: 'Perfil', costas: 'Costas' }

interface UploadReference {
  slot: number
  arquivoLocal: string
  comfyName: string
  previewUrl: string
  nome: string
  isBlob: boolean
}

interface SceneEnqueueOptions {
  references?: ReferenciaEscolhida[]
  audioPath?: string
  audioComfyName?: string
  audioCalc?: CalculoFrames | null
  useFirstReferenceAsFrame?: boolean
  useSecondReferenceAsLastFrame?: boolean
}

function fromStorage(key: string): WorkflowConfig {
  try {
    const saved = localStorage.getItem(key)
    return saved ? (JSON.parse(saved) as WorkflowConfig) : blankWorkflow()
  } catch {
    return blankWorkflow()
  }
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000) + 1
}

export default function App() {
  const [aba, setAba] = useState<Aba>('i2v')
  const [cast, setCast] = useState<Entidade[]>([])
  const [locations, setLocations] = useState<Entidade[]>([])
  const [assets, setAssets] = useState<Ativo[]>([])
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [toast, setToast] = useState('')
  const [jobs, setJobs] = useState<QueueJob[]>([])
  const [takes, setTakes] = useState<TakeSalvo[]>([])
  const [lastImage, setLastImage] = useState<ImagemGerada | null>(null)
  const [concatBusy, setConcatBusy] = useState(false)
  const [freeingVram, setFreeingVram] = useState(false)

  const [workflows, setWorkflows] = useState<Record<ModoWorkflow, WorkflowConfig>>(() => ({
    i2v: fromStorage('novela-workflow-i2v'),
    omni: fromStorage('novela-workflow-omni'),
    t2v: fromStorage('novela-workflow-t2v'),
    image: fromStorage('novela-workflow-image'),
  }))
  const [showWorkflow, setShowWorkflow] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [promptBeforeOptimization, setPromptBeforeOptimization] = useState<string | null>(null)
  const [imagePrompt, setImagePrompt] = useState('')
  const [seed, setSeed] = useState<number>(randomSeed)
  const [resolucao, setResolucao] = useState('720p')
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9')
  const [movimento, setMovimento] = useState('medio')
  const [duracao, setDuracao] = useState(5)
  const [capitulo, setCapitulo] = useState(1)
  const [cena, setCena] = useState(1)
  const [provider, setProvider] = useState<ProvedorVideo>('comfyui_local')
  const [breathingRoom, setBreathingRoom] = useState(1.5)
  const [defaultFps, setDefaultFps] = useState(24)

  const [firstFrame, setFirstFrame] = useState('')
  const [lastFrame, setLastFrame] = useState('')
  const [firstFramePreview, setFirstFramePreview] = useState('')
  const [lastFramePreview, setLastFramePreview] = useState('')
  const [activeFrame, setActiveFrame] = useState<'first' | 'last'>('first')
  const [selectedTake, setSelectedTake] = useState<TakeSalvo | null>(null)
  const [muted, setMuted] = useState(true)

  const [omniUploads, setOmniUploads] = useState<Record<number, UploadReference>>({})
  const [audioPath, setAudioPath] = useState('')
  const [audioComfyName, setAudioComfyName] = useState('')
  const [audioCalc, setAudioCalc] = useState<CalculoFrames | null>(null)
  const [audioBusy, setAudioBusy] = useState(false)
  const [useAudioDuration, setUseAudioDuration] = useState(true)
  const [elevenMode, setElevenMode] = useState<'tts' | 'sts'>('tts')
  const [ttsText, setTtsText] = useState('')
  const [selectedVoiceCharacter, setSelectedVoiceCharacter] = useState('')

  const [chosenRefs, setChosenRefs] = useState<ReferenciaEscolhida[]>([])
  const [allocatedRefs, setAllocatedRefs] = useState<ReferenciaAlocada[]>([])
  const [includeAnchors, setIncludeAnchors] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [optimization, setOptimization] = useState<{ prompt_otimizado: string; avisos: string[] } | null>(null)

  const [sceneDescription, setSceneDescription] = useState('')
  const [sceneTakes, setSceneTakes] = useState<TakeRoteiro[]>([])
  const [sceneBusy, setSceneBusy] = useState(false)
  const [directorAudioAssetId, setDirectorAudioAssetId] = useState('')
  const [directorAudioComfyName, setDirectorAudioComfyName] = useState('')
  const [directorAudioCalc, setDirectorAudioCalc] = useState<CalculoFrames | null>(null)

  const [entityKind, setEntityKind] = useState<'character' | 'location'>('character')
  const [editing, setEditing] = useState<Entidade | null>(null)
  const [entityName, setEntityName] = useState('')
  const [anchor, setAnchor] = useState('')
  const [voiceId, setVoiceId] = useState('')
  const [savingEntity, setSavingEntity] = useState(false)

  const [config, setConfig] = useState<StudioConfig | null>(null)
  const [geminiKey, setGeminiKey] = useState('')
  const [elevenKey, setElevenKey] = useState('')
  const [wan3Key, setWan3Key] = useState('')
  const [klingKey, setKlingKey] = useState('')
  const [savingConfig, setSavingConfig] = useState(false)

  const blobUrlsRef = useRef<Set<string>>(new Set())
  const trackBlob = (url: string) => {
    blobUrlsRef.current.add(url)
    return url
  }
  const revokeBlob = (url: string) => {
    if (url.startsWith('blob:') && blobUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url)
      blobUrlsRef.current.delete(url)
    }
  }

  useEffect(() => {
    const urls = blobUrlsRef.current
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  const notify = useCallback((message: string) => setToast(message), [])

  const refreshLibrary = useCallback(async () => {
    try {
      const [characters, places, savedAssets] = await Promise.all([api.cast(), api.locations(), api.assets()])
      setCast(characters)
      setLocations(places)
      setAssets(savedAssets)
    } catch (error) {
      notify(errorMessage(error))
    }
  }, [notify])

  const refreshQueue = useCallback(async () => {
    try {
      setJobs(await api.queueList())
    } catch {
      /* ignora erro transitório */
    }
  }, [])

  const refreshTakes = useCallback(async () => {
    try {
      setTakes(await api.takes())
    } catch {
      /* ignora erro transitório */
    }
  }, [])

  const handleSocketEvent = useCallback(
    (event: QueueSocketEvent) => {
      void refreshQueue()
      if (event.status === 'concluido') {
        if (event.take) {
          setTakes((current) => [event.take!, ...current.filter((item) => item.id !== event.take!.id)])
          setSelectedTake(event.take)
          notify(`Take ${String(event.take.take).padStart(2, '0')} concluído e salvo no Drive.`)
        }
        if (event.imagem) {
          setLastImage(event.imagem)
          notify('Frame auxiliar gerado com sucesso.')
        }
      } else if (event.status === 'erro' && event.mensagem) {
        notify(event.mensagem)
      }
    },
    [notify, refreshQueue],
  )

  const wsOnline = useQueueSocket(handleSocketEvent)

  useEffect(() => {
    void refreshLibrary()
    void refreshTakes()
    void refreshQueue()
    void api
      .config()
      .then((cfg) => {
        setConfig(cfg)
        setDefaultFps(cfg.default_fps)
        setBreathingRoom(cfg.default_breathing_room_s)
      })
      .catch(() => undefined)

    ;(['i2v', 'omni', 't2v', 'image'] as ModoWorkflow[]).forEach((mode) => {
      if (!localStorage.getItem(`novela-workflow-${mode}`)) {
        void api
          .workflow(mode)
          .then((res) => setWorkflows((prev) => ({ ...prev, [mode]: { workflow: res.workflow, bindings: res.bindings } })))
          .catch(() => undefined)
      }
    })

    const pollHealth = () => {
      void api
        .health()
        .then(setHealth)
        .catch(() => setHealth(null))
    }
    pollHealth()
    const timer = window.setInterval(pollHealth, 12000)
    return () => window.clearInterval(timer)
  }, [refreshLibrary, refreshQueue, refreshTakes])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 4500)
    return () => window.clearTimeout(id)
  }, [toast])

  const online = health?.comfyui === 'conectado'
  const vram = extractVram(health)
  const pendingCount = jobs.filter((job) => job.status === 'pendente' || job.status === 'executando').length
  const activeWorkflowMode: ModoWorkflow = aba === 'omni' ? 'omni' : aba === 'imagem' ? 'image' : 'i2v'

  async function uploadFrame(file: File, isFinal = false) {
    try {
      const result = await api.upload(file)
      void refreshLibrary()
      const comfyName = result.subfolder_comfyui ? `${result.subfolder_comfyui}/${result.nome_comfyui}` : result.nome_comfyui
      const preview = trackBlob(URL.createObjectURL(file))
      if (isFinal) {
        revokeBlob(lastFramePreview)
        setLastFrame(comfyName)
        setLastFramePreview(preview)
      } else {
        revokeBlob(firstFramePreview)
        setFirstFrame(comfyName)
        setFirstFramePreview(preview)
      }
      notify(isFinal ? 'Frame final enviado ao ComfyUI.' : 'Frame inicial enviado ao ComfyUI.')
    } catch (error) {
      void refreshLibrary()
      notify(errorMessage(error))
    }
  }

  async function uploadOmniReference(file: File, requestedSlot?: number) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      notify('Use uma imagem PNG, JPG ou WebP como referência.')
      return
    }
    const occupied = new Set(Object.keys(omniUploads).map(Number))
    const slot = requestedSlot || Array.from({ length: 9 }, (_, i) => i + 1).find((i) => !occupied.has(i))
    if (!slot) {
      notify('Os nove slots @image1..@image9 já estão preenchidos.')
      return
    }
    try {
      const result = await api.upload(file)
      void refreshLibrary()
      const comfyName = result.subfolder_comfyui ? `${result.subfolder_comfyui}/${result.nome_comfyui}` : result.nome_comfyui
      const preview = trackBlob(URL.createObjectURL(file))
      setOmniUploads((current) => {
        if (current[slot]?.isBlob) revokeBlob(current[slot].previewUrl)
        return {
          ...current,
          [slot]: { slot, arquivoLocal: result.arquivo_local, comfyName, previewUrl: preview, nome: file.name, isBlob: true },
        }
      })
      notify(`Imagem enviada para @image${slot}.`)
    } catch (error) {
      void refreshLibrary()
      notify(errorMessage(error))
    }
  }

  async function prepareReferences(promptValue: string, includeUploads: boolean, references = chosenRefs) {
    let nextPrompt = promptValue
    let libraryRefs: ReferenciaAlocada[] = []
    if (references.length) {
      const result = await api.allocate(references, promptValue, includeAnchors)
      libraryRefs = result.referencias
      nextPrompt = result.prompt
    }
    const uploads = includeUploads ? Object.values(omniUploads) : []
    const occupied = new Set(uploads.map((item) => item.slot))
    let nextSlot = 1
    const remappedLibrary = libraryRefs.map((item) => {
      while (occupied.has(nextSlot)) nextSlot += 1
      const slot = nextSlot++
      occupied.add(slot)
      return { ...item, slot: `@image${slot}` }
    })
    const directRefs: ReferenciaAlocada[] = uploads.map((item) => ({
      slot: `@image${item.slot}`,
      origem: 'upload',
      entity_id: `upload-${item.slot}`,
      nome: item.nome,
      path: item.arquivoLocal,
      prompt_ancora_en: '',
      comfy_valor: item.comfyName,
    }))
    return {
      referencias: [...remappedLibrary, ...directRefs].sort((a, b) => Number(a.slot.slice(6)) - Number(b.slot.slice(6))),
      prompt: nextPrompt,
    }
  }

  async function recalculateFrames(path: string, margin: number) {
    try {
      setAudioCalc(await api.frames(path, defaultFps, margin))
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function uploadAudio(file: File) {
    setAudioBusy(true)
    try {
      const result = await api.upload(file)
      void refreshLibrary()
      const calculated = await api.frames(result.arquivo_local, defaultFps, breathingRoom)
      setAudioPath(result.arquivo_local)
      setAudioComfyName(result.nome_comfyui)
      setAudioCalc(calculated)
      setUseAudioDuration(true)
      notify('Áudio carregado e duração calculada.')
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setAudioBusy(false)
    }
  }

  async function runElevenLabs() {
    if (elevenMode === 'tts' && !ttsText.trim()) {
      notify('Escreva a fala em PT-BR antes de gerar o áudio.')
      return
    }
    if (elevenMode === 'sts' && !audioPath) {
      notify('Envie um áudio-guia primeiro para conversão STS.')
      return
    }
    setAudioBusy(true)
    try {
      const result = await api.eleven({
        modo: elevenMode,
        personagem_id: selectedVoiceCharacter || undefined,
        texto: elevenMode === 'tts' ? ttsText : undefined,
        audio_path: elevenMode === 'sts' ? audioPath : undefined,
        fps: defaultFps,
        margem_respiro_s: breathingRoom,
      })
      setAudioPath(result.arquivo_local)
      void refreshLibrary()
      setAudioCalc(result.metadados)
      setAudioComfyName(result.nome_comfyui)
      setUseAudioDuration(true)
      notify(`Áudio ElevenLabs (${elevenMode.toUpperCase()}) pronto e frames calculados.`)
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setAudioBusy(false)
    }
  }

  function toggleRef(ref: ReferenciaEscolhida) {
    const exists = chosenRefs.some(
      (item) => item.tipo === ref.tipo && item.id === ref.id && item.angulo === ref.angulo && item.indice_foto === ref.indice_foto,
    )
    if (exists) {
      setChosenRefs((items) =>
        items.filter((item) => !(item.tipo === ref.tipo && item.id === ref.id && item.angulo === ref.angulo && item.indice_foto === ref.indice_foto)),
      )
      setAllocatedRefs([])
    } else if (chosenRefs.length + (aba === 'omni' ? Object.keys(omniUploads).length : 0) >= 9) {
      notify('O Modo Omni aceita até nove referências por take.')
    } else {
      setChosenRefs((items) => [...items, ref])
      setAllocatedRefs([])
    }
  }

  async function allocate() {
    if (!chosenRefs.length && (aba !== 'omni' || !Object.keys(omniUploads).length)) {
      setAllocatedRefs([])
      return
    }
    try {
      const result = await prepareReferences(prompt, aba === 'omni')
      setAllocatedRefs(result.referencias)
      if (includeAnchors) setPrompt(result.prompt)
      notify(`${result.referencias.length} referência(s) alocadas em @image1–@image${result.referencias.length}.`)
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  function clearAudio() {
    setAudioPath('')
    setAudioComfyName('')
    setAudioCalc(null)
    setUseAudioDuration(true)
    notify('Áudio removido. O vídeo usará o slider de duração e som nativo do H3.')
  }

  function insertTagIntoPrompt(tag: string) {
    setPrompt((value) => {
      if (value.includes(tag)) return value
      const trimmed = value.trimEnd()
      return trimmed ? `${trimmed} ${tag}` : tag
    })
  }

  function bindingsFor(
    mode: ModoWorkflow,
    seedValue: number,
    promptValue: string,
    refs: ReferenciaAlocada[],
    audioFrames?: CalculoFrames,
    firstFrameValue = firstFrame,
    lastFrameValue = lastFrame,
    audioNameValue = audioComfyName,
  ) {
    const current = workflows[mode]
    const [width, height] = resolutionDimensions(resolucao, aspectRatio)
    const omniFrames =
      audioFrames && useAudioDuration ? audioFrames.total_frames : estimateManualFrames(duracao, defaultFps)
    const values: Record<string, unknown> = {
      prompt: promptValue,
      first_frame: firstFrameValue,
      last_frame: lastFrameValue || undefined,
      audio: audioNameValue || undefined,
      total_frames: mode === 'omni' ? omniFrames : estimateManualFrames(duracao, defaultFps),
      seed: seedValue,
      fps: defaultFps,
      width,
      height,
      resolution: resolucao,
      aspect_ratio: aspectRatio,
      movement: movimento,
    }
    refs.forEach((ref) => {
      values[`image${ref.slot.slice('@image'.length)}`] = ref.comfy_valor || ref.path
    })
    const mapped: Record<string, { node_id: string; input_name: string; value: unknown }> = {}
    Object.entries(current.bindings).forEach(([key, target]) => {
      if (values[key] !== undefined && values[key] !== null && values[key] !== '') {
        mapped[key] = { ...target, value: values[key] }
      }
    })
    return mapped
  }

  async function enqueue(
    mode: ModoWorkflow,
    overridePrompt?: string,
    overrideSeed?: number,
    overrideTitle?: string,
    overrideProvider?: ProvedorVideo,
    sceneOptions?: SceneEnqueueOptions,
  ) {
    const effectiveProvider = overrideProvider ?? (mode === 'image' ? 'comfyui_local' : provider)
    const activeWf = workflows[mode]
    if (effectiveProvider === 'comfyui_local' && !Object.keys(activeWf.workflow).length) {
      setShowWorkflow(true)
      notify('Configure o workflow JSON para este modo.')
      return
    }
    let effectivePrompt = overridePrompt ?? (mode === 'image' ? imagePrompt : prompt)
    let refs = allocatedRefs
    const referenceChoices = sceneOptions?.references ?? chosenRefs
    const hasSceneReferences = sceneOptions?.references !== undefined
    const shouldPrepareRefs = hasSceneReferences || (mode === 'omni' && (chosenRefs.length || Object.keys(omniUploads).length))
    if (shouldPrepareRefs) {
      try {
        const result = await prepareReferences(effectivePrompt, mode === 'omni' && !hasSceneReferences, referenceChoices)
        refs = result.referencias
        setAllocatedRefs(refs)
        if (includeAnchors && referenceChoices.length) {
          effectivePrompt = result.prompt
          if (!overridePrompt) setPrompt(result.prompt)
        }
      } catch (error) {
        notify(errorMessage(error))
        return
      }
    }
    const firstFrameValue = sceneOptions?.useFirstReferenceAsFrame
      ? refs[0]?.comfy_valor || firstFrame
      : firstFrame
    const lastFrameValue = sceneOptions?.useSecondReferenceAsLastFrame
      ? refs[1]?.comfy_valor || lastFrame
      : lastFrame
    const audioPathValue = sceneOptions?.audioPath ?? audioPath
    const audioComfyNameValue = sceneOptions?.audioComfyName ?? audioComfyName
    const audioFramesValue = sceneOptions?.audioCalc ?? audioCalc ?? undefined
    if (mode === 'i2v' && effectiveProvider === 'comfyui_local' && !firstFrameValue) {
      notify('Envie um frame inicial antes de gerar I2V.')
      return
    }
    if (mode === 'omni' && effectiveProvider === 'comfyui_local') {
      if (!effectivePrompt.trim() && refs.length === 0 && !audioPathValue) {
        notify('Informe ao menos um prompt, uma referência visual ou um áudio para gerar no Modo Omni.')
        return
      }
    }

    const seedValue = overrideSeed ?? seed
    const payload: Record<string, unknown> = {
      modo: mode,
      provider: effectiveProvider,
      titulo: overrideTitle,
      workflow: activeWf.workflow,
      bindings: bindingsFor(mode, seedValue, effectivePrompt, refs, audioFramesValue, firstFrameValue, lastFrameValue, audioComfyNameValue),
      capitulo,
      cena,
      seed: seedValue,
      prompt_original: mode === 'image' ? imagePrompt : prompt,
      prompt_usado: effectivePrompt,
      fps: defaultFps,
      duracao_s: duracao,
      usar_duracao_audio: Boolean(audioPathValue && (sceneOptions?.audioPath ? true : useAudioDuration)),
      margem_respiro_s: breathingRoom,
      resolucao,
      aspect_ratio: aspectRatio,
      movimento,
      referencias: refs.map((ref) => ({
        slot: ref.slot,
        origem: ref.origem,
        entity_id: ref.entity_id,
        angulo: ref.angulo,
        path: ref.path,
      })),
      ...(mode === 'omni' && audioPathValue ? { audio_path: audioPathValue } : {}),
    }

    try {
      const job = await api.enqueueJob(payload)
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)])
      setSeed(randomSeed())
      notify('Job enviado para a fila sequencial.')
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function cancelJob(jobId: string) {
    try {
      await api.cancelJob(jobId)
      await refreshQueue()
      notify('Cancelamento solicitado.')
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function optimizePrompt() {
    if (!prompt.trim()) {
      notify('Escreva um prompt antes de pedir a otimização.')
      return
    }
    setOptimizing(true)
    try {
      const result = await api.optimize(prompt)
      setOptimization({ prompt_otimizado: result.prompt_otimizado, avisos: result.avisos })
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setOptimizing(false)
    }
  }

  async function continueFrom(take: TakeSalvo) {
    try {
      const result = await api.continueFrame(take.output_video_path)
      setFirstFrame(result.nome_comfyui || result.nome)
      const folder = take.output_video_path.replace(/[^/]+$/, '')
      revokeBlob(firstFramePreview)
      setFirstFramePreview(mediaUrl(`${folder}${result.nome}`))
      setSelectedTake(null)
      setActiveFrame('first')
      setAba('i2v')
      notify('Último frame extraído e definido como frame inicial.')
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function useGeneratedImageAsFirstFrame(image: ImagemGerada) {
    try {
      const resp = await fetch(mediaUrl(image.relative_path))
      const blob = await resp.blob()
      const file = new File([blob], image.relative_path.split('/').pop() || 'frame.png', { type: blob.type || 'image/png' })
      await uploadFrame(file, false)
      setSelectedTake(null)
      setActiveFrame('first')
      setAba('i2v')
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function sendGeneratedImageToOmni(image: ImagemGerada) {
    try {
      const resp = await fetch(mediaUrl(image.relative_path))
      const blob = await resp.blob()
      const file = new File([blob], image.relative_path.split('/').pop() || 'frame.png', { type: blob.type || 'image/png' })
      await uploadOmniReference(file)
      setAba('omni')
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function planScene() {
    if (!sceneDescription.trim()) {
      notify('Descreva a cena em PT-BR primeiro.')
      return
    }
    setSceneBusy(true)
    try {
      const references = chosenRefs.map((ref, index) => {
        const entity = ref.tipo === 'elenco'
          ? cast.find((item) => item.id === ref.id)
          : ref.tipo === 'locacao'
            ? locations.find((item) => item.id === ref.id)
            : assets.find((item) => item.id === ref.id)
        return {
          slot: `@image${index + 1}`,
          tipo: ref.tipo,
          nome: entity?.nome || 'Referência visual',
          prompt_ancora_en: entity && 'prompt_ancora_en' in entity ? entity.prompt_ancora_en : entity && 'descricao' in entity ? entity.descricao : '',
        }
      })
      const result = await api.breakScene(sceneDescription, references, resolucao, aspectRatio)
      setSceneTakes(result.takes)
      notify(`${result.takes.length} takes sugeridos. Revise antes de enviar à fila.`)
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setSceneBusy(false)
    }
  }

  async function enqueueSceneTake(take: TakeRoteiro) {
    const requestedMode: ModoWorkflow = take.tipo_workflow === 'Omni_Ref2VA_Audio'
      ? 'omni'
      : take.tipo_workflow === 'Text2Video'
        ? 't2v'
        : 'i2v'
    const selectedPairs = take.referencias_sugeridas
      .map((slot) => ({ slot, ref: chosenRefs[Number(slot.replace('@image', '')) - 1] }))
      .filter((item): item is { slot: string; ref: ReferenciaEscolhida } => Boolean(item.ref))
    const selectedByModel = selectedPairs.map((item) => item.ref)
    const i2vReferenceLimit = take.tipo_workflow === 'I2V_FirstLastFrame' ? 2 : 1
    const references = requestedMode === 'i2v'
      ? (selectedByModel.length ? selectedByModel : chosenRefs).slice(0, i2vReferenceLimit)
      : selectedByModel.length
        ? selectedByModel
        : requestedMode === 'omni' || (requestedMode === 't2v' && chosenRefs.length > 0)
          ? chosenRefs
          : []
    const mode: ModoWorkflow = requestedMode === 't2v' && references.length > 0 ? 'omni' : requestedMode
    const options: SceneEnqueueOptions = { references }
    if (mode === 'i2v' && references.length) {
      options.useFirstReferenceAsFrame = true
      options.useSecondReferenceAsLastFrame = take.tipo_workflow === 'I2V_FirstLastFrame' && references.length > 1
    }
    if (mode === 'omni' && directorAudioAssetId && directorAudioCalc) {
      const audioAsset = assets.find((asset) => asset.id === directorAudioAssetId)
      if (audioAsset) {
        options.audioPath = audioAsset.relative_path
        options.audioComfyName = directorAudioComfyName
        options.audioCalc = directorAudioCalc
      }
    }
    const resolvedMode = mode === 'i2v' && !references.length && !firstFrame ? 'omni' : mode
    if (resolvedMode !== mode) notify('Este take I2V não tinha frame inicial nem referência visual; foi encaminhado para o Modo Omni.')
    const slotMap = new Map<string, string>()
    selectedPairs.forEach((item) => {
      const index = references.findIndex((ref) => ref === item.ref)
      if (index >= 0) slotMap.set(item.slot, `@image${index + 1}`)
    })
    const remappedPrompt = take.prompt_visual.replace(/@image([1-9])\b/g, (tag) => slotMap.get(tag) || (selectedPairs.length ? 'referência visual' : tag))
    const referenceNotes = resolvedMode === 'omni' ? references.map((ref, index) => {
      const entity = ref.tipo === 'elenco'
        ? cast.find((item) => item.id === ref.id)
        : ref.tipo === 'locacao'
          ? locations.find((item) => item.id === ref.id)
          : assets.find((item) => item.id === ref.id)
      const note = entity && 'prompt_ancora_en' in entity ? entity.prompt_ancora_en : entity && 'descricao' in entity ? entity.descricao : ''
      return `@image${index + 1} é ${entity?.nome || 'referência visual'}${note ? `: ${note}` : ''}.`
    }).join(' ') : ''
    const promptForTake = referenceNotes && !/@image[1-9]\b/.test(remappedPrompt)
      ? `${remappedPrompt.trim()} ${referenceNotes}`.trim()
      : remappedPrompt
    await enqueue(
      resolvedMode,
      promptForTake,
      seed + take.ordem,
      `Take ${take.ordem} · ${take.titulo}`,
      undefined,
      options,
    )
  }

  async function sendSceneBatch() {
    for (const take of [...sceneTakes].sort((a, b) => a.ordem - b.ordem)) {
      await enqueueSceneTake(take)
    }
  }

  async function concatCurrentScene() {
    setConcatBusy(true)
    try {
      const res = await api.concatScene(capitulo, cena, resolucao, aspectRatio, defaultFps)
      notify(`Cena concatenada via ffmpeg (${res.takes_unidos} takes).`)
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setConcatBusy(false)
    }
  }

  async function freeVramNow() {
    setFreeingVram(true)
    try {
      const res = await api.freeVram()
      notify(res.mensagem)
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setFreeingVram(false)
    }
  }

  async function saveEntity() {
    if (!entityName.trim() || !anchor.trim()) {
      notify('Preencha o nome e o prompt-âncora.')
      return
    }
    setSavingEntity(true)
    try {
      if (entityKind === 'character') {
        if (editing) await api.updateCharacter(editing.id, entityName, anchor, voiceId)
        else await api.createCharacter(entityName, anchor, voiceId)
      } else if (editing) {
        await api.updateLocation(editing.id, entityName, anchor)
      } else {
        await api.createLocation(entityName, anchor)
      }
      setEditing(null)
      setEntityName('')
      setAnchor('')
      setVoiceId('')
      await refreshLibrary()
      notify(entityKind === 'character' ? 'Personagem salvo.' : 'Locação salva.')
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setSavingEntity(false)
    }
  }

  async function uploadAsset(file: File) {
    try {
      const asset = await api.uploadAsset(file)
      await refreshLibrary()
      notify(`“${asset.nome}” foi guardado na Biblioteca de Ativos.`)
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function removeAsset(id: string) {
    try {
      await api.deleteAsset(id)
      await refreshLibrary()
      if (directorAudioAssetId === id) {
        setDirectorAudioAssetId('')
        setDirectorAudioComfyName('')
        setDirectorAudioCalc(null)
      }
      notify('Ativo removido da biblioteca.')
    } catch (error) {
      notify(errorMessage(error))
    }
  }

  async function selectDirectorAudio(id: string) {
    setDirectorAudioAssetId(id)
    setDirectorAudioComfyName('')
    setDirectorAudioCalc(null)
    if (!id) return
    const asset = assets.find((item) => item.id === id)
    if (!asset) return
    try {
      const [prepared, calculation] = await Promise.all([
        api.prepareAssetAudio(asset.id),
        api.frames(asset.relative_path, defaultFps, breathingRoom),
      ])
      setDirectorAudioComfyName(prepared.nome_comfyui)
      setDirectorAudioCalc(calculation)
      notify(`Áudio “${asset.nome}” pronto para takes Omni.`)
    } catch (error) {
      setDirectorAudioAssetId('')
      notify(errorMessage(error))
    }
  }

  async function saveSettings() {
    setSavingConfig(true)
    try {
      const result = await api.saveConfig({
        gemini_api_key: geminiKey.trim() || undefined,
        elevenlabs_api_key: elevenKey.trim() || undefined,
        wan3_api_key: wan3Key.trim() || undefined,
        kling_api_key: klingKey.trim() || undefined,
        default_fps: defaultFps,
        default_breathing_room_s: breathingRoom,
      })
      setConfig(result)
      setGeminiKey('')
      setElevenKey('')
      setWan3Key('')
      setKlingKey('')
      notify('Configurações e chaves salvas com segurança.')
    } catch (error) {
      notify(errorMessage(error))
    } finally {
      setSavingConfig(false)
    }
  }

  function insertSilentTag() {
    setPrompt((value) => (value.includes(SILENT_TAG) ? value : `${SILENT_TAG}${value.trim() ? `\n\n${value}` : ''}`))
    notify('Trava de silêncio completa inserida no prompt.')
  }

  function clearScene() {
    revokeBlob(firstFramePreview)
    revokeBlob(lastFramePreview)
    Object.values(omniUploads).forEach((item) => item.isBlob && revokeBlob(item.previewUrl))
    setPrompt('')
    setFirstFrame('')
    setLastFrame('')
    setFirstFramePreview('')
    setLastFramePreview('')
    setChosenRefs([])
    setAllocatedRefs([])
    setOmniUploads({})
    setAudioPath('')
    setAudioComfyName('')
    setAudioCalc(null)
    setSelectedTake(null)
    notify('Cena limpa. Elenco, locações e takes salvos foram preservados.')
  }

  function regenerate(take: TakeSalvo, sameSeed: boolean) {
    const nextSeed = sameSeed && take.seed ? take.seed : randomSeed()
    const previousPrompt = take.prompt_usado || take.prompt_original || prompt
    const mode: ModoWorkflow = take.workflow === 'omni' ? 'omni' : take.workflow === 't2v' ? 't2v' : 'i2v'
    setAba(mode === 'omni' ? 'omni' : 'i2v')
    setSeed(nextSeed)
    setPrompt(previousPrompt)
    setSelectedTake(take)
    void enqueue(mode, previousPrompt, nextSeed, `Regeração · Take ${String(take.take).padStart(2, '0')}`)
  }

  const moodRef = chosenRefs[0]
  const moodboardImage = moodRef ? referencePreview(moodRef, cast, locations, assets) : ''
  const unifiedOmniSlots = (() => {
    type UnifiedSlot = {
      slot: number
      source: 'upload' | 'library'
      previewUrl: string
      label: string
      ref?: ReferenciaEscolhida
    }
    const slots: Record<number, UnifiedSlot> = {}
    Object.values(omniUploads).forEach((upload) => {
      slots[upload.slot] = { slot: upload.slot, source: 'upload', previewUrl: upload.previewUrl, label: upload.nome }
    })
    let next = 1
    chosenRefs.forEach((ref) => {
      while (slots[next] && next <= 9) next += 1
      if (next <= 9) {
        const entity = ref.tipo === 'elenco'
          ? cast.find((item) => item.id === ref.id)
          : ref.tipo === 'locacao'
            ? locations.find((item) => item.id === ref.id)
            : assets.find((item) => item.id === ref.id)
        slots[next] = {
          slot: next,
          source: 'library',
          previewUrl: referencePreview(ref, cast, locations, assets),
          label: entity?.nome || 'Referência',
          ref,
        }
        next += 1
      }
    })
    return slots
  })()
  const totalOmniRefs = Object.keys(unifiedOmniSlots).length
  const effectiveManualFrames = estimateManualFrames(duracao, defaultFps)
  const omniUsingAudio = aba === 'omni' && Boolean(audioPath && audioCalc && useAudioDuration)
  const effectiveFramesLabel = omniUsingAudio && audioCalc
    ? `Auto (áudio): ${formatSeconds(audioCalc.segundos_totais)} · ${audioCalc.total_frames} frames`
    : `${duracao.toFixed(1)}s · ${effectiveManualFrames} frames`
  const stageImage =
    aba === 'omni'
      ? unifiedOmniSlots[1]?.previewUrl || Object.values(unifiedOmniSlots)[0]?.previewUrl || moodboardImage
      : activeFrame === 'last'
        ? lastFramePreview
        : firstFramePreview
  const omniHasAnyInput = Boolean(prompt.trim() || totalOmniRefs > 0 || audioPath)

  return (
    <div className="vidra-shell">
      <div className="ambient-glow ambient-one" />
      <div className="ambient-glow ambient-two" />

      <TopBar
        aba={aba}
        onNavigate={setAba}
        capitulo={capitulo}
        cena={cena}
        onCapituloChange={setCapitulo}
        onCenaChange={setCena}
        online={online}
        wsOnline={wsOnline}
        vram={vram}
      />

      {(aba === 'i2v' || aba === 'omni') && (
        <main className="shot-layout">
          <LeftToolbar
            aspectRatio={aspectRatio}
            onSilent={insertSilentTag}
            onToggleRatio={() => setAspectRatio((value) => (value === '16:9' ? '9:16' : '16:9'))}
            onWorkflow={() => setShowWorkflow(true)}
            onClear={clearScene}
          />

          <section className="stage-column">
            <div className="stage-heading">
              <div>
                <p className="eyebrow">PLANO DE CENA · CAPÍTULO {String(capitulo).padStart(2, '0')}</p>
                <h1>{aba === 'omni' ? 'Referências em movimento (Ref2VA)' : 'Plano de Cena (I2V)'}</h1>
              </div>
              <span className={`stage-status ${online ? 'ready' : ''}`}>
                <i />
                {online ? 'Pronto para criar' : 'ComfyUI desconectado'}
              </span>
            </div>

            <div className={`preview-stage ${aspectRatio === '9:16' ? 'portrait-stage' : ''}`}>
              <DropSurface
                className="stage-drop"
                inputId="stage-frame-picker"
                accept="image/png,image/jpeg,image/webp"
                browse={false}
                onFile={(file) => (aba === 'omni' ? void uploadOmniReference(file) : void uploadFrame(file, activeFrame === 'last'))}
                onReference={toggleRef}
              >
                {selectedTake ? (
                  <video className="stage-video" key={selectedTake.id} src={mediaUrl(selectedTake.output_video_path)} controls playsInline muted={muted} />
                ) : stageImage ? (
                  <img
                    className="stage-image"
                    src={stageImage}
                    alt={aba === 'omni' ? 'Referência visual ativa' : activeFrame === 'last' ? 'Frame final ativo' : 'Frame inicial ativo'}
                  />
                ) : (
                  <div className="stage-empty">
                    <div className="empty-aperture">
                      <Aperture size={38} strokeWidth={1.2} />
                    </div>
                    <b>{aba === 'omni' ? 'Monte o moodboard da cena' : 'Adicione o primeiro frame'}</b>
                    <span>
                      {aba === 'omni'
                        ? 'Arraste uma referência visual para cá ou selecione elenco e locações.'
                        : 'Arraste uma imagem para o palco ou solte nos cartões abaixo.'}
                    </span>
                    <button onClick={() => document.getElementById('stage-frame-picker')?.click()}>
                      <ImagePlus size={15} /> Escolher imagem
                    </button>
                  </div>
                )}
                {selectedTake && (
                  <div className="stage-video-label">
                    <Film size={14} />
                    Cap. {String(selectedTake.capitulo).padStart(2, '0')} · Cena {String(selectedTake.cena).padStart(2, '0')} · Take{' '}
                    {String(selectedTake.take).padStart(2, '0')}
                  </div>
                )}
                {!selectedTake && stageImage && (
                  <div className="stage-overlay-label">
                    <span>{aba === 'omni' ? 'REFERÊNCIA ATIVA' : activeFrame === 'last' ? 'FRAME FINAL' : 'FRAME INICIAL'}</span>
                    <b>{aba === 'omni' ? 'Ref2VA' : `I2V · ${defaultFps} FPS`}</b>
                  </div>
                )}
              </DropSurface>
              <div className="stage-corner stage-corner-left">
                <span className="corner-dot" />
                PRÉ-VISUALIZAÇÃO
              </div>
              <div className="stage-corner stage-corner-right">
                <span>{resolucao}</span>
                <span>{aspectRatio}</span>
              </div>
            </div>

            {aba === 'i2v' ? (
              <div className="frame-tray">
                <FrameUpload
                  label="Frame inicial"
                  description="Obrigatório · abre o take"
                  current={firstFramePreview}
                  onChange={(file) => file && void uploadFrame(file)}
                  active={activeFrame === 'first'}
                  onActivate={() => {
                    setActiveFrame('first')
                    setSelectedTake(null)
                  }}
                />
                <FrameUpload
                  label="Frame final"
                  description="Opcional · guia o encerramento"
                  current={lastFramePreview}
                  onChange={(file) => file && void uploadFrame(file, true)}
                  active={activeFrame === 'last'}
                  onActivate={() => {
                    setActiveFrame('last')
                    setSelectedTake(null)
                  }}
                />
                <div className="frame-tray-note">
                  <span className="sparkle-mini">
                    <Sparkles size={15} />
                  </span>
                  <div>
                    <b>Continuidade visual</b>
                    <span>Extraia o último frame de qualquer take para abrir o próximo.</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="omni-slots-panel">
                <div className="omni-slots-title">
                  <div>
                    <span className="eyebrow">MAPA DE REFERÊNCIAS · OPCIONAL</span>
                    <b>
                      Slots Omni <span>{totalOmniRefs}/9</span>
                    </b>
                  </div>
                  <span>Solte PNG · JPG · WebP ou clique no Elenco</span>
                </div>
                <div className="omni-slot-grid">
                  {Array.from({ length: 9 }, (_, index) => {
                    const slot = index + 1
                    const item = unifiedOmniSlots[slot]
                    return (
                      <DropSurface
                        key={slot}
                        className={`omni-slot ${item ? 'slot-filled' : ''}`}
                        accept="image/png,image/jpeg,image/webp"
                        onFile={(file) => void uploadOmniReference(file, slot)}
                      >
                        {item ? (
                          <>
                            {item.previewUrl ? (
                              <img src={item.previewUrl} alt={item.label} />
                            ) : (
                              <UsersPlaceholder name={item.label} />
                            )}
                            <button
                              type="button"
                              className="slot-insert-tag"
                              title={`Inserir @image${slot} no prompt (${item.label})`}
                              onClick={(event) => {
                                event.stopPropagation()
                                insertTagIntoPrompt(`@image${slot}`)
                                notify(`@image${slot} inserido no prompt.`)
                              }}
                            >
                              + @image{slot}
                            </button>
                            <button
                              type="button"
                              className="slot-remove"
                              title={`Remover @image${slot}`}
                              onClick={(event) => {
                                event.stopPropagation()
                                if (item.source === 'upload') {
                                  setOmniUploads((current) => {
                                    const next = { ...current }
                                    if (next[slot]?.isBlob) revokeBlob(next[slot].previewUrl)
                                    delete next[slot]
                                    return next
                                  })
                                } else if (item.ref) {
                                  toggleRef(item.ref)
                                }
                              }}
                            >
                              <X size={12} />
                            </button>
                          </>
                        ) : (
                          <>
                            <Plus size={15} />
                            <span>@image{slot}</span>
                          </>
                        )}
                      </DropSurface>
                    )
                  })}
                </div>
              </div>
            )}

            {aba === 'omni' && (
              <div className="audio-summary-strip">
                <div className="wave-icon">
                  <AudioLines size={16} />
                </div>
                <div>
                  <b>{audioCalc ? 'Áudio anexado para lip-sync' : 'Sem áudio externo (som nativo)'}</b>
                  <span>
                    {audioCalc
                      ? useAudioDuration
                        ? `${formatSeconds(audioCalc.duracao_audio_s)} + ${audioCalc.margem_respiro_s.toFixed(1)}s respiro · ${audioCalc.total_frames} frames`
                        : `${formatSeconds(audioCalc.duracao_audio_s)} anexado · usando slider manual (${duracao.toFixed(1)}s)`
                      : `Opcional — o vídeo será gerado com ${duracao.toFixed(1)}s (${effectiveManualFrames} frames).`}
                  </span>
                </div>
                <span className="audio-strip-state">{audioCalc ? 'WAV / MP3' : 'OPCIONAL'}</span>
              </div>
            )}
          </section>

          <aside className="assistant-column">
            <section className="assistant-card glass-card">
              <div className="assistant-head">
                <div className="assistant-orb">
                  <Sparkles size={17} />
                </div>
                <div>
                  <span className="eyebrow">ASSISTENTE DE CENA</span>
                  <h2>Diretor IA</h2>
                </div>
                <span className="gemini-tag">GEMINI</span>
              </div>

              <label className="glass-field" htmlFor="prompt">
                <span>
                  <Sparkles size={14} /> Prompt visual <small>EN visual · falas PT-BR</small>
                </span>
                <textarea
                  id="prompt"
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder='Ex.: A slow dolly-in follows @image1 through the rain-soaked station. She turns and whispers: "Eu sabia que você voltaria."'
                  rows={6}
                />
              </label>

              <div className="prompt-meter">
                <span>{prompt.trim() ? prompt.trim().split(/\s+/).length : 0} palavras · tags protegidas</span>
                {promptBeforeOptimization !== null && (
                  <button
                    onClick={() => {
                      setPrompt(promptBeforeOptimization)
                      setPromptBeforeOptimization(null)
                    }}
                  >
                    Restaurar original
                  </button>
                )}
              </div>

              <button className="optimize-action" onClick={() => void optimizePrompt()} disabled={optimizing}>
                {optimizing ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                Otimizar Prompt com Diretor IA
                <ChevronRight size={15} />
              </button>

              <div className="quick-pills">
                <button onClick={() => setAspectRatio('16:9')}>16:9</button>
                <button onClick={() => setResolucao('720p')}>720p</button>
                <button onClick={() => setMovimento('baixo')}>Movimento baixo</button>
                <button onClick={() => setMovimento('fixo/guan')}>Câmera fixa</button>
              </div>

              <div className="duration-slider-card">
                <div className="duration-slider-head">
                  <span>Duração</span>
                  <span className="duration-pill">{effectiveFramesLabel}</span>
                </div>
                <input
                  type="range"
                  className="duration-range"
                  min={1}
                  max={10}
                  step={0.5}
                  value={duracao}
                  style={{ '--slider-pct': `${((duracao - 1) / 9) * 100}%` } as React.CSSProperties}
                  aria-label="Duração em segundos"
                  onChange={(event) => {
                    setDuracao(Number(event.target.value))
                    if (aba === 'omni' && useAudioDuration) setUseAudioDuration(false)
                  }}
                />
                <div className="duration-presets">
                  {[3, 5, 8, 10].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      className={duracao === sec && !omniUsingAudio ? 'active' : ''}
                      onClick={() => {
                        setDuracao(sec)
                        if (aba === 'omni' && useAudioDuration) setUseAudioDuration(false)
                      }}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
                {aba === 'omni' && audioPath && audioCalc && (
                  <label className="check-label" style={{ marginTop: 8 }}>
                    <input
                      type="checkbox"
                      checked={useAudioDuration}
                      onChange={(event) => setUseAudioDuration(event.target.checked)}
                    />
                    Ajustar duração automaticamente ao áudio
                  </label>
                )}
              </div>

              {aba === 'omni' && (
                <div className="assistant-audio">
                  <div className="assistant-section-title">
                    <div>
                      <span className="eyebrow">FAIXA DE ÁUDIO</span>
                      <b>
                        Áudio de referência <span className="optional-badge">OPCIONAL</span>
                      </b>
                    </div>
                    {audioPath && (
                      <button type="button" className="audio-clear-btn" onClick={clearAudio} title="Remover áudio">
                        <X size={12} /> Remover
                      </button>
                    )}
                  </div>
                  <p className="audio-optional-hint">Opcional — sem áudio, o MiniMax H3 gera o som nativamente.</p>

                  <DropSurface className="audio-drop" accept=".wav,.mp3,audio/wav,audio/mpeg" onFile={(file) => void uploadAudio(file)}>
                    <div className="audio-drop-icon">
                      <Upload size={16} />
                    </div>
                    <div>
                      <b>{audioPath ? 'Áudio carregado' : 'Solte WAV ou MP3 aqui'}</b>
                      <span>{audioPath ? `${formatSeconds(audioCalc?.duracao_audio_s || 0)} · clique para trocar` : 'ou clique para procurar'}</span>
                    </div>
                    <ChevronRight size={15} />
                  </DropSurface>

                  <div className="eleven-mode-toggle">
                    <button className={elevenMode === 'tts' ? 'active' : ''} onClick={() => setElevenMode('tts')}>
                      ElevenLabs TTS
                    </button>
                    <button className={elevenMode === 'sts' ? 'active' : ''} onClick={() => setElevenMode('sts')}>
                      ElevenLabs STS
                    </button>
                  </div>

                  {elevenMode === 'tts' ? (
                    <div className="tts-row">
                      <select
                        value={selectedVoiceCharacter}
                        onChange={(event) => setSelectedVoiceCharacter(event.target.value)}
                        aria-label="Voz do personagem"
                      >
                        <option value="">Voz do elenco</option>
                        {cast
                          .filter((item) => item.elevenlabs_voice_id)
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.nome}
                            </option>
                          ))}
                      </select>
                      <input value={ttsText} onChange={(event) => setTtsText(event.target.value)} placeholder="Fala em PT-BR…" />
                      <button title="Gerar voz ElevenLabs TTS" onClick={() => void runElevenLabs()} disabled={audioBusy}>
                        {audioBusy ? <LoaderCircle className="spin" size={15} /> : <Mic2 size={15} />}
                      </button>
                    </div>
                  ) : (
                    <div className="tts-row sts-row">
                      <select
                        value={selectedVoiceCharacter}
                        onChange={(event) => setSelectedVoiceCharacter(event.target.value)}
                        aria-label="Voz alvo para STS"
                      >
                        <option value="">Escolha a voz alvo do elenco</option>
                        {cast
                          .filter((item) => item.elevenlabs_voice_id)
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.nome}
                            </option>
                          ))}
                      </select>
                      <button title="Converter áudio-guia com ElevenLabs STS" onClick={() => void runElevenLabs()} disabled={audioBusy || !audioPath}>
                        {audioBusy ? <LoaderCircle className="spin" size={15} /> : <Mic2 size={15} />}
                      </button>
                    </div>
                  )}

                  {audioPath && (
                    <label className="select-field" style={{ marginTop: 8 }}>
                      <span>Margem de respiro dramático (segundos)</span>
                      <input
                        type="number"
                        min={0}
                        max={4}
                        step={0.1}
                        value={breathingRoom}
                        onChange={(event) => {
                          const value = Math.max(0, Math.min(4, Number(event.target.value) || 0))
                          setBreathingRoom(value)
                          if (audioPath) void recalculateFrames(audioPath, value)
                        }}
                      />
                    </label>
                  )}

                  {audioCalc && (
                    <div className="audio-metrics">
                      <span>
                        <small>Respiro</small>
                        <b>+{audioCalc.margem_respiro_s.toFixed(1)}s</b>
                      </span>
                      <span>
                        <small>Total</small>
                        <b>{formatSeconds(audioCalc.segundos_totais)}</b>
                      </span>
                      <span>
                        <small>Frames (H3)</small>
                        <b>{audioCalc.total_frames}</b>
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="generation-controls">
                <FieldSelect label="Resolução" value={resolucao} onChange={setResolucao} options={['480p', '720p', '1080p'].map((v) => [v, v])} />
                <FieldSelect
                  label="Movimento"
                  value={movimento}
                  onChange={setMovimento}
                  options={[
                    ['fixo/guan', 'Fixo / Guan'],
                    ['baixo', 'Baixo'],
                    ['medio', 'Médio'],
                    ['alto', 'Alto'],
                  ]}
                />
                <FieldSelect
                  label="Provedor"
                  value={provider}
                  onChange={(v) => setProvider(v as ProvedorVideo)}
                  options={[
                    ['comfyui_local', 'ComfyUI Local (L4)'],
                    ['wan3', config?.cloud_providers?.wan3?.configured ? 'Wan 3.0 (Cloud)' : 'Wan 3.0 (sem chave)'],
                    ['kling', config?.cloud_providers?.kling?.configured ? 'Kling (Cloud)' : 'Kling (sem chave)'],
                  ]}
                />
              </div>

              <button
                className="generate-cta"
                onClick={() => void enqueue(aba === 'omni' ? 'omni' : 'i2v')}
                disabled={
                  (provider === 'comfyui_local' && !online) ||
                  (aba === 'omni' && provider === 'comfyui_local' && !omniHasAnyInput) ||
                  (aba === 'i2v' && provider === 'comfyui_local' && !firstFrame)
                }
              >
                <span>{pendingCount ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}</span>
                <b>Enfileirar Take</b>
                <small>{pendingCount ? `${pendingCount} na fila` : provider === 'comfyui_local' ? 'ComfyUI L4' : provider.toUpperCase()}</small>
                <ChevronRight size={17} />
              </button>

              <div className="seed-workflow">
                <span>
                  Seed <b>{seed}</b>
                </span>
                <button onClick={() => setSeed(randomSeed())} title="Nova seed">
                  <RefreshCw size={13} />
                </button>
                <button onClick={() => setShowWorkflow(true)}>
                  <Settings2 size={13} /> Workflow
                </button>
              </div>
            </section>

            <section className="moodboard-card glass-card">
              <div className="assistant-section-title">
                <div>
                  <span className="eyebrow">MOODBOARD / PERSONA</span>
                  <b>Elenco & Locações</b>
                </div>
                <button className="moodboard-add" title="Abrir biblioteca" onClick={() => setAba('biblioteca')}>
                  <Plus size={17} />
                </button>
              </div>
              <p className="moodboard-help">Clique para vincular ou arraste um card ao palco.</p>
              <ReferencePicker
                cast={cast}
                locations={locations}
                assets={assets}
                selected={chosenRefs}
                onToggle={toggleRef}
                onAllocate={() => void allocate()}
                allocated={allocatedRefs}
                includeAnchors={includeAnchors}
                onAnchors={setIncludeAnchors}
              />
              <div className="moodboard-footer">
                <span>{totalOmniRefs} selecionada(s)</span>
                <span>0–9 · @image1–@image9</span>
              </div>
            </section>
          </aside>
        </main>
      )}

      {aba === 'diretor' && (
        <DirectorView
          sceneDescription={sceneDescription}
          setSceneDescription={setSceneDescription}
          sceneTakes={sceneTakes}
          setSceneTakes={setSceneTakes}
          castCount={cast.length}
          locationCount={locations.length}
          cast={cast}
          locations={locations}
          assets={assets}
          selectedReferences={chosenRefs}
          onToggleReference={toggleRef}
          selectedAudioAssetId={directorAudioAssetId}
          onSelectAudioAsset={(id) => void selectDirectorAudio(id)}
          audioDurationLabel={directorAudioCalc ? formatSeconds(directorAudioCalc.duracao_audio_s) : ''}
          resolucao={resolucao}
          aspectRatio={aspectRatio}
          busy={sceneBusy}
          onPlanScene={() => void planScene()}
          onSendBatch={() => void sendSceneBatch()}
          onEnqueueTake={(take) => {
            void enqueueSceneTake(take)
          }}
        />
      )}

      {aba === 'imagem' && (
        <ImageStudioView
          prompt={imagePrompt}
          setPrompt={setImagePrompt}
          resolucao={resolucao}
          setResolucao={setResolucao}
          aspectRatio={aspectRatio}
          setAspectRatio={setAspectRatio}
          seed={seed}
          onRandomSeed={() => setSeed(randomSeed())}
          online={online}
          busy={jobs.some((j) => j.modo === 'image' && (j.status === 'pendente' || j.status === 'executando'))}
          lastImage={lastImage}
          onGenerate={() => void enqueue('image', imagePrompt, seed, 'Frame auxiliar · P-H3-Image', 'comfyui_local')}
          onUseAsFirstFrame={(img) => void useGeneratedImageAsFirstFrame(img)}
          onSendToOmni={(img) => void sendGeneratedImageToOmni(img)}
          onOpenWorkflow={() => setShowWorkflow(true)}
        />
      )}

      {aba === 'biblioteca' && (
        <CastLibraryView
          count={cast.length + locations.length}
          cast={cast}
          locations={locations}
          assets={assets}
          kind={entityKind}
          setKind={setEntityKind}
          editing={editing}
          name={entityName}
          setName={setEntityName}
          anchor={anchor}
          setAnchor={setAnchor}
          voiceId={voiceId}
          setVoiceId={setVoiceId}
          saving={savingEntity}
          onSave={() => void saveEntity()}
          onEdit={(item, kind) => {
            setEntityKind(kind)
            setEditing(item)
            setEntityName(item.nome)
            setAnchor(item.prompt_ancora_en)
            setVoiceId(item.elevenlabs_voice_id || '')
          }}
          onCancel={() => {
            setEditing(null)
            setEntityName('')
            setAnchor('')
            setVoiceId('')
          }}
          onDelete={async (item, kind) => {
            try {
              if (kind === 'character') await api.deleteCharacter(item.id)
              else await api.deleteLocation(item.id)
              await refreshLibrary()
              notify('Registro removido da biblioteca.')
            } catch (error) {
              notify(errorMessage(error))
            }
          }}
          onUploadAngle={async (id, angle, file) => {
            if (!file) return
            try {
              await api.uploadCharacterPhoto(id, angle, file)
              await refreshLibrary()
              notify(`Foto ${angleLabels[angle].toLowerCase()} atualizada.`)
            } catch (error) {
              notify(errorMessage(error))
            }
          }}
          onDeleteAngle={async (id, angle) => {
            try {
              await api.deleteCharacterPhoto(id, angle)
              await refreshLibrary()
              notify(`Foto ${angleLabels[angle].toLowerCase()} removida.`)
            } catch (error) {
              notify(errorMessage(error))
            }
          }}
          onUploadPlace={async (id, file) => {
            if (!file) return
            try {
              await api.uploadLocationPhoto(id, file)
              await refreshLibrary()
              notify('Foto de locação adicionada.')
            } catch (error) {
              notify(errorMessage(error))
            }
          }}
          onDeletePlacePhoto={async (id, index) => {
            try {
              await api.deleteLocationPhoto(id, index)
              await refreshLibrary()
              notify('Foto da locação removida.')
            } catch (error) {
              notify(errorMessage(error))
            }
          }}
          onUploadAsset={(file) => void uploadAsset(file)}
          onDeleteAsset={(id) => void removeAsset(id)}
        />
      )}

      {aba === 'configuracoes' && (
        <SettingsView
          config={config}
          geminiKey={geminiKey}
          elevenKey={elevenKey}
          wan3Key={wan3Key}
          klingKey={klingKey}
          defaultFps={defaultFps}
          defaultBreathing={breathingRoom}
          onGeminiKeyChange={setGeminiKey}
          onElevenKeyChange={setElevenKey}
          onWan3KeyChange={setWan3Key}
          onKlingKeyChange={setKlingKey}
          onDefaultFpsChange={setDefaultFps}
          onDefaultBreathingChange={setBreathingRoom}
          online={online}
          wsOnline={wsOnline}
          vram={vram}
          pendingCount={pendingCount}
          saving={savingConfig}
          freeing={freeingVram}
          onSave={() => void saveSettings()}
          onFreeVram={() => void freeVramNow()}
        />
      )}

      <TimelineQueueDock
        capitulo={capitulo}
        cena={cena}
        aspectRatio={aspectRatio}
        resolucao={resolucao}
        duracaoLabel={omniUsingAudio && audioCalc ? formatSeconds(audioCalc.segundos_totais) : `${duracao.toFixed(1)}s`}
        movimento={movimento}
        muted={muted}
        wsOnline={wsOnline}
        jobs={jobs}
        takes={takes}
        selectedTake={selectedTake}
        concatBusy={concatBusy}
        onToggleMute={() => setMuted((value) => !value)}
        onSelectTake={setSelectedTake}
        onContinueFrom={(take) => void continueFrom(take)}
        onRegenerate={regenerate}
        onCancelJob={(jobId) => void cancelJob(jobId)}
        onConcatScene={() => void concatCurrentScene()}
        onOpenWorkflow={() => setShowWorkflow(true)}
      />

      {showWorkflow && (
        <WorkflowModal
          mode={activeWorkflowMode}
          config={workflows[activeWorkflowMode]}
          onClose={() => setShowWorkflow(false)}
          onSave={(value) => {
            setWorkflows((prev) => ({ ...prev, [activeWorkflowMode]: value }))
            localStorage.setItem(`novela-workflow-${activeWorkflowMode}`, JSON.stringify(value))
            setShowWorkflow(false)
            notify('Workflow e mapeamentos salvos neste navegador.')
          }}
        />
      )}

      {optimization && (
        <OptimizationModal
          original={prompt}
          optimized={optimization.prompt_otimizado}
          warnings={optimization.avisos}
          onClose={() => setOptimization(null)}
          onApply={() => {
            setPromptBeforeOptimization(prompt)
            setPrompt(optimization.prompt_otimizado)
            setOptimization(null)
            notify('Prompt otimizado aplicado. Você pode restaurar o original abaixo do campo de prompt.')
          }}
        />
      )}

      {toast && (
        <div className="toast">
          <span>{toast}</span>
          <button onClick={() => setToast('')} aria-label="Fechar aviso">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  )
}

function UsersPlaceholder({ name }: { name: string }) {
  return (
    <span className="slot-text-placeholder" title={name}>
      {name.slice(0, 6)}
    </span>
  )
}
