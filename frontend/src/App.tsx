import { useCallback, useEffect, useState } from 'react'
import {
  Activity, Aperture, AudioLines, BookOpen, Check, ChevronDown, Clapperboard, CircleHelp,
  Cloud, Film, FolderOpen, ImagePlus, KeyRound, Layers3, LoaderCircle, Mic2, Pencil,
  Play, Plus, RefreshCw, Send, Settings2, ShieldCheck, Sparkles, Trash2, Upload, Users, X,
} from 'lucide-react'
import { api, mediaUrl, takeFromResponse, wsQueueUrl } from './services/api'
import type { Aba, Angulo, CalculoFrames, Entidade, ReferenciaAlocada, ReferenciaEscolhida, TakeRoteiro, TakeSalvo, TrabalhoFila, WorkflowConfig } from './types'

const angles: Angulo[] = ['close', 'frente', 'perfil', 'costas']
const angleLabels: Record<Angulo, string> = { close: 'Close', frente: 'Frente', perfil: 'Perfil', costas: 'Costas' }
const blankWorkflow = (): WorkflowConfig => ({ workflow: {}, bindings: {} })
const mapKeys = ['prompt', 'first_frame', 'last_frame', 'audio', 'total_frames', 'seed', 'fps', 'width', 'height', 'resolution', 'aspect_ratio', 'movement', ...Array.from({ length: 9 }, (_, i) => `image${i + 1}`)]

function fromStorage(key: string): WorkflowConfig {
  try {
    const saved = localStorage.getItem(key)
    return saved ? JSON.parse(saved) as WorkflowConfig : blankWorkflow()
  } catch {
    return blankWorkflow()
  }
}

function App() {
  const [aba, setAba] = useState<Aba>('i2v')
  const [cast, setCast] = useState<Entidade[]>([])
  const [locations, setLocations] = useState<Entidade[]>([])
  const [online, setOnline] = useState(false)
  const [wsOnline, setWsOnline] = useState(false)
  const [toast, setToast] = useState('')
  const [jobs, setJobs] = useState<TrabalhoFila[]>([])
  const [takes, setTakes] = useState<TakeSalvo[]>([])
  const [workflowI2v, setWorkflowI2v] = useState<WorkflowConfig>(() => fromStorage('novela-workflow-i2v'))
  const [workflowOmni, setWorkflowOmni] = useState<WorkflowConfig>(() => fromStorage('novela-workflow-omni'))
  const [showWorkflow, setShowWorkflow] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [promptBeforeOptimization, setPromptBeforeOptimization] = useState<string | null>(null)
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 2_000_000_000) + 1)
  const [resolucao, setResolucao] = useState('720p')
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9')
  const [movimento, setMovimento] = useState('medio')
  const [duracao, setDuracao] = useState(5)
  const [capitulo, setCapitulo] = useState(1)
  const [cena, setCena] = useState(1)
  const [firstFrame, setFirstFrame] = useState('')
  const [lastFrame, setLastFrame] = useState('')
  const [firstFrameFile, setFirstFrameFile] = useState('')
  const [audioPath, setAudioPath] = useState('')
  const [audioComfyName, setAudioComfyName] = useState('')
  const [audioCalc, setAudioCalc] = useState<CalculoFrames | null>(null)
  const [audioBusy, setAudioBusy] = useState(false)
  const [ttsText, setTtsText] = useState('')
  const [chosenRefs, setChosenRefs] = useState<ReferenciaEscolhida[]>([])
  const [allocatedRefs, setAllocatedRefs] = useState<ReferenciaAlocada[]>([])
  const [includeAnchors, setIncludeAnchors] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const [optimization, setOptimization] = useState<{ prompt_otimizado: string; avisos: string[] } | null>(null)

  const [sceneDescription, setSceneDescription] = useState('')
  const [sceneTakes, setSceneTakes] = useState<TakeRoteiro[]>([])
  const [sceneBusy, setSceneBusy] = useState(false)
  const [entityKind, setEntityKind] = useState<'character' | 'location'>('character')
  const [editing, setEditing] = useState<Entidade | null>(null)
  const [entityName, setEntityName] = useState('')
  const [anchor, setAnchor] = useState('')
  const [voiceId, setVoiceId] = useState('')
  const [savingEntity, setSavingEntity] = useState(false)
  const [selectedVoiceCharacter, setSelectedVoiceCharacter] = useState('')
  const [config, setConfig] = useState<{ gemini_api_key: { configured: boolean; mascara: string | null }; elevenlabs_api_key: { configured: boolean; mascara: string | null }; gemini_model: string } | null>(null)
  const [geminiKey, setGeminiKey] = useState('')
  const [elevenKey, setElevenKey] = useState('')
  const [savingConfig, setSavingConfig] = useState(false)

  const workflow = aba === 'omni' ? workflowOmni : workflowI2v
  const currentMode = aba === 'omni' ? 'omni' : 'i2v'

  const refreshLibrary = useCallback(async () => {
    try {
      const [characters, places] = await Promise.all([api.cast(), api.locations()])
      setCast(characters)
      setLocations(places)
    } catch (error) { notify(errorMessage(error)) }
  }, [])

  useEffect(() => {
    void refreshLibrary()
    void api.takes().then(setTakes).catch(() => undefined)
    if (!localStorage.getItem('novela-workflow-i2v')) void api.workflow('i2v').then((value) => setWorkflowI2v({ workflow: value.workflow, bindings: value.bindings })).catch((error) => notify(errorMessage(error)))
    if (!localStorage.getItem('novela-workflow-omni')) void api.workflow('omni').then((value) => setWorkflowOmni({ workflow: value.workflow, bindings: value.bindings })).catch((error) => notify(errorMessage(error)))
    void api.health().then((result) => setOnline(result.comfyui === 'conectado')).catch(() => setOnline(false))
    const timer = window.setInterval(() => {
      void api.health().then((result) => setOnline(result.comfyui === 'conectado')).catch(() => setOnline(false))
    }, 12000)
    return () => window.clearInterval(timer)
  }, [refreshLibrary])

  useEffect(() => {
    let socket: WebSocket | undefined
    let retryTimer = 0
    let retry = 0
    let cancelled = false
    const connect = () => {
      if (cancelled) return
      socket = new WebSocket(wsQueueUrl())
      socket.onopen = () => { setWsOnline(true); retry = 0 }
      socket.onclose = () => {
        setWsOnline(false)
        if (!cancelled) retryTimer = window.setTimeout(connect, Math.min(7000, 600 * 2 ** retry++))
      }
      socket.onerror = () => socket?.close()
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as { status?: string; mensagem?: string; take?: TakeSalvo | null; progresso?: number }
          if (!data.status || data.status === 'conectado') return
          setJobs((current) => {
            const index = current.findIndex((item) => item.status === 'executando')
            if (index < 0) return current
            const next = [...current]
            next[index] = { ...next[index], status: data.status === 'concluido' ? 'concluido' : data.status === 'erro' ? 'erro' : 'executando', progresso: data.progresso ?? next[index].progresso, mensagem: data.mensagem, take: data.take || next[index].take }
            return next
          })
        } catch { /* ignora evento inválido */ }
      }
    }
    connect()
    return () => { cancelled = true; window.clearTimeout(retryTimer); socket?.close() }
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 4200)
    return () => window.clearTimeout(id)
  }, [toast])

  function notify(message: string) { setToast(message) }

  async function uploadFrame(file: File, final = false) {
    try {
      const result = await api.upload(file)
      const comfyName = result.subfolder_comfyui ? `${result.subfolder_comfyui}/${result.nome_comfyui}` : result.nome_comfyui
      if (final) setLastFrame(comfyName)
      else { setFirstFrame(comfyName); setFirstFrameFile(URL.createObjectURL(file)) }
      notify(final ? 'Frame final enviado ao ComfyUI.' : 'Frame inicial enviado ao ComfyUI.')
    } catch (error) { notify(errorMessage(error)) }
  }

  async function uploadAudio(file: File) {
    setAudioBusy(true)
    try {
      const result = await api.upload(file)
      const calculated = await api.frames(result.arquivo_local)
      setAudioPath(result.arquivo_local)
      setAudioComfyName(result.nome_comfyui)
      setAudioCalc(calculated)
      notify('Áudio carregado e duração calculada.')
    } catch (error) { notify(errorMessage(error)) }
    finally { setAudioBusy(false) }
  }

  async function generateAudio() {
    if (!ttsText.trim()) { notify('Escreva a fala em PT-BR antes de gerar o áudio.'); return }
    setAudioBusy(true)
    try {
      const result = await api.eleven({ modo: 'tts', personagem_id: selectedVoiceCharacter || undefined, texto: ttsText })
      setAudioPath(result.arquivo_local)
      setAudioCalc(result.metadados)
      // O backend sincroniza o áudio TTS com a pasta de entrada do ComfyUI.
      setAudioComfyName(result.nome_comfyui)
      notify('Áudio ElevenLabs gerado e duração calculada.')
    } catch (error) { notify(errorMessage(error)) }
    finally { setAudioBusy(false) }
  }

  function toggleRef(ref: ReferenciaEscolhida) {
    const exists = chosenRefs.some((item) => item.tipo === ref.tipo && item.id === ref.id && item.angulo === ref.angulo && item.indice_foto === ref.indice_foto)
    if (exists) {
      setChosenRefs((items) => items.filter((item) => !(item.tipo === ref.tipo && item.id === ref.id && item.angulo === ref.angulo && item.indice_foto === ref.indice_foto)))
      setAllocatedRefs([])
    } else if (chosenRefs.length >= 9) notify('O Modo Omni aceita até nove referências por take.')
    else { setChosenRefs((items) => [...items, ref]); setAllocatedRefs([]) }
  }

  async function allocate() {
    if (!chosenRefs.length) { setAllocatedRefs([]); return }
    try {
      const result = await api.allocate(chosenRefs, prompt, includeAnchors)
      setAllocatedRefs(result.referencias)
      if (includeAnchors) setPrompt(result.prompt)
      notify(`${result.referencias.length} referências alocadas em @image1–@image${result.referencias.length}.`)
    } catch (error) { notify(errorMessage(error)) }
  }

  function bindingsFor(mode: 'i2v' | 'omni', seedValue: number, promptValue: string, refs: ReferenciaAlocada[], audioFrames?: CalculoFrames) {
    const current = mode === 'i2v' ? workflowI2v : workflowOmni
    const [width, height] = resolutionDimensions(resolucao, aspectRatio)
    const values: Record<string, unknown> = {
      prompt: promptValue,
      first_frame: firstFrame,
      last_frame: lastFrame || undefined,
      audio: audioComfyName,
      total_frames: mode === 'omni' ? audioFrames?.total_frames : Math.round(24 * duracao) + 1,
      seed: seedValue,
      fps: 24,
      width,
      height,
      resolution: resolucao,
      aspect_ratio: aspectRatio,
      movement: movimento,
    }
    refs.forEach((ref) => { values[`image${ref.slot.slice('@image'.length)}`] = ref.comfy_valor || ref.path })
    const mapped: Record<string, { node_id: string; input_name: string; value: unknown }> = {}
    Object.entries(current.bindings).forEach(([key, target]) => {
      if (values[key] !== undefined && values[key] !== null) mapped[key] = { ...target, value: values[key] }
    })
    return mapped
  }

  async function enqueue(mode: 'i2v' | 'omni', overridePrompt?: string, overrideSeed?: number, overrideTitle?: string) {
    const activeWorkflow = mode === 'i2v' ? workflowI2v : workflowOmni
    if (!Object.keys(activeWorkflow.workflow).length) {
      setShowWorkflow(true)
      notify('Carregue o JSON do workflow ComfyUI em Configurar workflow para este modo.')
      return
    }
    let effectivePrompt = overridePrompt ?? prompt
    let refs = allocatedRefs
    if (chosenRefs.length) {
      try {
        const result = await api.allocate(chosenRefs, effectivePrompt, includeAnchors)
        refs = result.referencias
        setAllocatedRefs(refs)
        if (includeAnchors) {
          effectivePrompt = result.prompt
          if (!overridePrompt) setPrompt(result.prompt)
        }
      } catch (error) { notify(errorMessage(error)); return }
    }
    if (mode === 'i2v' && !firstFrame) { notify('Envie um frame inicial antes de gerar I2V.'); return }
    if (mode === 'omni' && refs.length === 0) { notify('Selecione pelo menos uma referência do elenco ou das locações para o modo Omni.'); return }
    if (mode === 'omni' && (!audioPath || !audioCalc)) { notify('Envie ou gere um áudio para calcular duração e frames do Omni.'); return }
    const seedValue = overrideSeed ?? seed
    const title = overrideTitle || (mode === 'omni' ? 'Take Omni · Ref2VA' : 'Take I2V · Primeiro Frame')
    const jobId = crypto.randomUUID()
    setJobs((current) => [{ id: jobId, titulo: title, status: 'executando', progresso: 8 }, ...current])
    const payload: Record<string, unknown> = {
      modo: mode,
      workflow: activeWorkflow.workflow,
      bindings: bindingsFor(mode, seedValue, effectivePrompt, refs, audioCalc || undefined),
      capitulo, cena, seed: seedValue, prompt_original: prompt, prompt_usado: effectivePrompt,
      fps: 24, resolucao, aspect_ratio: aspectRatio, movimento,
      referencias: refs.map((ref) => ({ slot: ref.slot, origem: ref.origem, entity_id: ref.entity_id, angulo: ref.angulo, path: ref.path })),
      ...(mode === 'omni' ? { audio_path: audioPath } : {}),
    }
    try {
      setJobs((current) => current.map((job) => job.id === jobId ? { ...job, progresso: 30 } : job))
      const response = await api.generate(payload)
      const take = takeFromResponse(response)
      setJobs((current) => current.map((job) => job.id === jobId ? { ...job, status: 'concluido', progresso: 100, take } : job))
      if (take) setTakes((current) => [take, ...current])
      setSeed(Math.floor(Math.random() * 2_000_000_000) + 1)
      notify('Take concluído e salvo na galeria.')
    } catch (error) {
      const message = errorMessage(error)
      setJobs((current) => current.map((job) => job.id === jobId ? { ...job, status: 'erro', mensagem: message } : job))
      notify(message)
    }
  }

  async function optimizePrompt() {
    if (!prompt.trim()) { notify('Escreva um prompt antes de pedir a otimização.'); return }
    setOptimizing(true)
    try {
      const result = await api.optimize(prompt)
      setOptimization({ prompt_otimizado: result.prompt_otimizado, avisos: result.avisos })
    } catch (error) { notify(errorMessage(error)) }
    finally { setOptimizing(false) }
  }

  async function continueFrom(take: TakeSalvo) {
    try {
      const result = await api.continueFrame(take.output_video_path)
      setFirstFrame(result.nome_comfyui || result.nome)
      setFirstFrameFile(result.arquivo_local)
      setAba('i2v')
      notify('Último frame extraído e enviado. Ele está selecionado como frame inicial.')
    } catch (error) { notify(errorMessage(error)) }
  }

  async function planScene() {
    if (!sceneDescription.trim()) { notify('Descreva a cena em PT-BR primeiro.'); return }
    setSceneBusy(true)
    try {
      const entities = [...cast, ...locations].map((item) => ({ id: item.id, nome: item.nome, tipo: 'entidade', prompt_ancora_en: item.prompt_ancora_en }))
      const result = await api.breakScene(sceneDescription, entities, resolucao, aspectRatio)
      setSceneTakes(result.takes)
      notify(`${result.takes.length} takes sugeridos. Revise os cartões antes de enviar à fila.`)
    } catch (error) { notify(errorMessage(error)) }
    finally { setSceneBusy(false) }
  }

  async function sendSceneBatch() {
    if (!sceneTakes.length) return
    for (const take of [...sceneTakes].sort((a, b) => a.ordem - b.ordem)) {
      const mode = take.tipo_workflow === 'Omni_Ref2VA_Audio' ? 'omni' : 'i2v'
      await enqueue(mode, take.prompt_visual, seed + take.ordem, `Cena · Take ${String(take.ordem).padStart(2, '0')} · ${take.titulo}`)
    }
  }

  async function saveEntity() {
    if (!entityName.trim() || !anchor.trim()) { notify('Preencha o nome e o prompt-âncora.'); return }
    setSavingEntity(true)
    try {
      if (entityKind === 'character') {
        if (editing) await api.updateCharacter(editing.id, entityName, anchor, voiceId)
        else await api.createCharacter(entityName, anchor, voiceId)
      } else if (editing) await api.updateLocation(editing.id, entityName, anchor)
      else await api.createLocation(entityName, anchor)
      setEditing(null); setEntityName(''); setAnchor(''); setVoiceId('')
      await refreshLibrary()
      notify(entityKind === 'character' ? 'Personagem salvo.' : 'Locação salva.')
    } catch (error) { notify(errorMessage(error)) }
    finally { setSavingEntity(false) }
  }

  function editEntity(item: Entidade, kind: 'character' | 'location') {
    setEntityKind(kind); setEditing(item); setEntityName(item.nome); setAnchor(item.prompt_ancora_en); setVoiceId(item.elevenlabs_voice_id || '')
  }

  async function uploadCharacterAngle(characterId: string, angle: Angulo, file?: File) {
    if (!file) return
    try { await api.uploadCharacterPhoto(characterId, angle, file); await refreshLibrary(); notify(`Foto ${angleLabels[angle].toLowerCase()} atualizada.`) }
    catch (error) { notify(errorMessage(error)) }
  }

  async function uploadPlacePhoto(placeId: string, file?: File) {
    if (!file) return
    try { await api.uploadLocationPhoto(placeId, file); await refreshLibrary(); notify('Foto de locação adicionada.') }
    catch (error) { notify(errorMessage(error)) }
  }

  async function loadConfig() {
    try { setConfig(await api.config()) } catch (error) { notify(errorMessage(error)) }
  }

  async function saveSettings() {
    setSavingConfig(true)
    try {
      const result = await api.saveConfig(geminiKey.trim() || undefined, elevenKey.trim() || undefined)
      setConfig(result as typeof config); setGeminiKey(''); setElevenKey('')
      notify('Configurações seguras atualizadas.')
    } catch (error) { notify(errorMessage(error)) }
    finally { setSavingConfig(false) }
  }

  useEffect(() => { if (aba === 'configuracoes' && !config) void loadConfig() }, [aba])

  const pendingCount = jobs.filter((job) => job.status === 'pendente' || job.status === 'executando').length
  const activeTake = jobs.find((job) => job.status === 'executando')
  return (
    <div className="app-shell min-h-screen bg-ink text-paper">
      <header className="topbar">
        <a className="brand" href="./" aria-label="NovelaStudio H3 início">
          <div className="brand-mark"><Clapperboard size={22} strokeWidth={1.5} /></div>
          <div><strong>Novela<span>Studio</span></strong><small>H3 · ESTÚDIO DE PRODUÇÃO</small></div>
        </a>
        <nav className="main-nav" aria-label="Módulos do estúdio">
          <NavButton active={aba === 'i2v'} onClick={() => setAba('i2v')} icon={<Aperture size={16} />}>I2V</NavButton>
          <NavButton active={aba === 'omni'} onClick={() => setAba('omni')} icon={<AudioLines size={16} />}>Modo Omni</NavButton>
          <NavButton active={aba === 'diretor'} onClick={() => setAba('diretor')} icon={<BookOpen size={16} />}>Diretor de Cena</NavButton>
          <NavButton active={aba === 'biblioteca'} onClick={() => setAba('biblioteca')} icon={<Users size={16} />}>Elenco & Locações</NavButton>
        </nav>
        <div className="top-actions">
          <span className={`connection ${online ? 'is-on' : ''}`}><i />ComfyUI {online ? 'online' : 'offline'}</span>
          <button className="icon-button settings-trigger" title="Configurações" onClick={() => setAba('configuracoes')}><Settings2 size={18} /></button>
          <div className="avatar">NS</div>
        </div>
      </header>

      <main className="workspace">
        <div className="workspace-heading">
          <div><p className="eyebrow">ESTÚDIO AUDIOVISUAL · CAPÍTULO {String(capitulo).padStart(2, '0')}</p><h1>{heading(aba)}</h1></div>
          <div className="heading-meta"><span className={`live-dot ${online ? 'active' : ''}`} />{online ? 'Engine pronto para produção' : 'Aguardando conexão com ComfyUI'}</div>
        </div>

        {(aba === 'i2v' || aba === 'omni') && <section className="studio-grid">
          <div className="studio-main panel-surface">
            <div className="panel-title-row"><div><span className="eyebrow">{aba === 'omni' ? 'GERAÇÃO MULTIMODAL' : 'IMAGE TO VIDEO'}</span><h2>{aba === 'omni' ? 'Referências + áudio' : 'Do primeiro frame à cena'}</h2></div><span className="mode-chip">{aba === 'omni' ? 'Ref2VA' : 'I2V'}</span></div>
            {aba === 'i2v' && <div className="frame-grid">
              <FrameUpload label="Frame inicial" description="A imagem que abre o take" current={firstFrameFile} onChange={(file) => file && void uploadFrame(file)} />
              <FrameUpload label="Frame final · opcional" description="Guia o encerramento do movimento" current={lastFrame} onChange={(file) => file && void uploadFrame(file, true)} />
            </div>}
            {aba === 'omni' && <div className="omni-intro"><div className="omni-icon"><AudioLines size={22} /></div><div><b>Referências visuais com voz sincronizada</b><p>Combine fotos do acervo com fala em WAV ou MP3. A duração e os frames são calculados antes do envio.</p></div></div>}
            <div className="prompt-block"><label className="field-label" htmlFor="prompt">Prompt da cena <span>Direção em inglês · falas em PT-BR</span></label><textarea id="prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Descreva a ação, a câmera e o clima. Ex.: A slow dolly-in follows Alana through the rain-soaked station. She stops, turns toward the platform and whispers: &quot;Eu sabia que você voltaria.&quot;" rows={5} /><div className="prompt-footer"><span>{prompt.trim() ? prompt.trim().split(/\s+/).length : 0} palavras · timecodes e tags protegidos</span><div className="prompt-actions">{promptBeforeOptimization !== null && <button className="text-link" onClick={() => { setPrompt(promptBeforeOptimization); setPromptBeforeOptimization(null) }}>Restaurar original</button>}<button className="button button-quiet" onClick={() => void optimizePrompt()} disabled={optimizing}>{optimizing ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />} Otimizar Prompt com Diretor IA</button></div></div></div>
            {aba === 'omni' && <div className="audio-panel"><div className="section-heading"><div><span className="eyebrow">FAIXA DE VOZ</span><h3>Áudio do take</h3></div>{audioCalc && <span className="audio-duration"><AudioLines size={15} />{formatSeconds(audioCalc.duracao_audio_s)}</span>}</div><div className="audio-controls"><label className="upload-audio button button-secondary"><Upload size={15} /> Enviar WAV / MP3<input type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" onChange={(event) => event.target.files?.[0] && void uploadAudio(event.target.files[0])} /></label><div className="tts-inline"><select value={selectedVoiceCharacter} onChange={(event) => setSelectedVoiceCharacter(event.target.value)} aria-label="Voz do personagem"><option value="">Voz do elenco</option>{cast.filter((item) => item.elevenlabs_voice_id).map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select><input value={ttsText} onChange={(event) => setTtsText(event.target.value)} placeholder="Fala em PT-BR para gerar voz..." /><button className="button button-secondary" onClick={() => void generateAudio()} disabled={audioBusy}><Mic2 size={15} /> Gerar voz</button></div></div>{audioBusy && <div className="inline-progress"><LoaderCircle className="spin" size={15} /> Analisando áudio e calculando duração…</div>}{audioCalc && <div className="frame-estimate"><div><span>Duração</span><b>{formatSeconds(audioCalc.duracao_audio_s)}</b></div><div><span>Respiro</span><b>+{audioCalc.margem_respiro_s.toFixed(1)}s</b></div><div><span>Total</span><b>{formatSeconds(audioCalc.segundos_totais)}</b></div><div><span>Frames · 24 FPS</span><b>{audioCalc.total_frames}</b></div></div>}</div>}
            <ReferencePicker cast={cast} locations={locations} selected={chosenRefs} onToggle={toggleRef} onAllocate={() => void allocate()} allocated={allocatedRefs} includeAnchors={includeAnchors} onAnchors={setIncludeAnchors} />
            <div className="settings-grid">
              {aba === 'i2v' && <FieldSelect label="Duração" value={String(duracao)} onChange={(value) => setDuracao(Number(value))} options={['3', '5', '10', '15'].map((value) => [value, `${value} segundos`])} />}
              <FieldSelect label="Resolução" value={resolucao} onChange={setResolucao} options={['480p', '720p', '1080p'].map((value) => [value, value])} />
              <FieldSelect label="Proporção" value={aspectRatio} onChange={(value) => setAspectRatio(value as '16:9' | '9:16')} options={['16:9', '9:16'].map((value) => [value, value])} />
              <FieldSelect label="Movimento" value={movimento} onChange={setMovimento} options={['fixo/guan', 'baixo', 'medio', 'alto'].map((value) => [value, value === 'medio' ? 'Médio' : value === 'fixo/guan' ? 'Fixo / Guan' : value[0].toUpperCase() + value.slice(1)])} />
              <label className="select-field"><span>Capítulo</span><input type="number" min="1" value={capitulo} onChange={(event) => setCapitulo(Number(event.target.value))} /></label>
              <label className="select-field"><span>Cena</span><input type="number" min="1" value={cena} onChange={(event) => setCena(Number(event.target.value))} /></label>
            </div>
            <div className="seed-line"><span>Seed do take</span><code>{seed}</code><button className="icon-button tiny" title="Criar seed" onClick={() => setSeed(Math.floor(Math.random() * 2_000_000_000) + 1)}><RefreshCw size={14} /></button><button className="text-link" onClick={() => setShowWorkflow(true)}>Configurar workflow <ChevronDown size={13} /></button></div>
            <button className="button button-primary generate-button" onClick={() => void enqueue(currentMode)} disabled={!online}><Sparkles size={17} /> Gerar take <span>·</span> {pendingCount ? `${pendingCount} na fila` : 'Pronto para enviar'}</button>
            {!online && <p className="hint-line">Inicie o ComfyUI local para habilitar a geração.</p>}
          </div>
          <aside className="workflow-card panel-surface"><div className="mini-head"><span className="eyebrow">CONFIGURAÇÃO DE CENA</span><button className="icon-button tiny" onClick={() => setShowWorkflow(true)}><Settings2 size={15} /></button></div><div className="workflow-preview"><div className="node-orbit"><span /><span /><span /><span /><Aperture size={25} /></div><h3>{Object.keys(workflow.workflow).length ? 'Workflow carregado' : 'Conecte seu workflow'}</h3><p>{Object.keys(workflow.workflow).length ? `${Object.keys(workflow.workflow).length} nós · ${Object.keys(workflow.bindings).length} entradas mapeadas` : 'Importe o JSON do ComfyUI e associe prompt, imagem e parâmetros.'}</p><button className="button button-secondary full" onClick={() => setShowWorkflow(true)}><FolderOpen size={15} /> {Object.keys(workflow.workflow).length ? 'Editar configuração' : 'Configurar workflow'}</button></div><div className="workflow-note"><ShieldCheck size={16} /><span>O backend valida entradas obrigatórias antes de enviar ao ComfyUI.</span></div><div className="workflow-note"><Layers3 size={16} /><span>Fila sequencial · um take por vez para proteger a VRAM.</span></div></aside>
        </section>}

        {aba === 'diretor' && <section className="director-layout"><div className="panel-surface director-compose"><div className="panel-title-row"><div><span className="eyebrow">GEMINI · ROTEIRO DE CENA</span><h2>Quebre a cena em takes</h2></div><span className="director-stamp"><Sparkles size={15} /> gemini-helium</span></div><p className="lede">Descreva a intenção dramática. O Diretor propõe enquadramentos e ações individuais; você revisa cada cartão antes da fila.</p><textarea className="scene-textarea" value={sceneDescription} onChange={(event) => setSceneDescription(event.target.value)} placeholder="Uma estação de trem vazia ao amanhecer. Alana espera por Samir. Quando ele chega, ela percebe que ele está ferido. A conversa começa contida e termina em um abraço silencioso." rows={8} /><div className="scene-options"><div className="scene-chip"><span>Elenco e locações</span><b>{cast.length} personagens · {locations.length} cenários</b></div><div className="scene-chip"><span>Formato alvo</span><b>{resolucao} · {aspectRatio}</b></div></div><button className="button button-primary" onClick={() => void planScene()} disabled={sceneBusy}>{sceneBusy ? <LoaderCircle className="spin" size={16} /> : <BookOpen size={16} />} Planejar takes com Diretor IA</button><div className="approval-note"><ShieldCheck size={16} /><span>A sugestão não entra na fila automaticamente. Edite e aprove os cartões abaixo.</span></div></div><div className="scene-results"><div className="section-heading"><div><span className="eyebrow">PRÉ-VISUALIZAÇÃO</span><h3>Decupagem da cena</h3></div>{sceneTakes.length > 0 && <button className="button button-secondary" onClick={() => void sendSceneBatch()}><Send size={14} /> Enviar lote para a fila</button>}</div>{sceneTakes.length ? <div className="take-cards">{sceneTakes.map((take, index) => <SceneCard key={`${take.ordem}-${index}`} take={take} onChange={(updated) => setSceneTakes((items) => items.map((item, i) => i === index ? updated : item))} onEnqueue={() => void enqueue(take.tipo_workflow === 'Omni_Ref2VA_Audio' ? 'omni' : 'i2v', take.prompt_visual, seed + take.ordem, `Take ${take.ordem} · ${take.titulo}`)} />)}</div> : <div className="empty-state"><div className="empty-icon"><Film size={21} /></div><b>A cena ainda está vazia</b><span>Seu roteiro revisável vai aparecer aqui take por take.</span></div>}</div></section>}

        {aba === 'biblioteca' && <LibraryPage cast={cast} locations={locations} kind={entityKind} setKind={setEntityKind} editing={editing} name={entityName} setName={setEntityName} anchor={anchor} setAnchor={setAnchor} voiceId={voiceId} setVoiceId={setVoiceId} saving={savingEntity} onSave={() => void saveEntity()} onEdit={editEntity} onCancel={() => { setEditing(null); setEntityName(''); setAnchor(''); setVoiceId('') }} onDelete={async (item, kind) => { try { if (kind === 'character') await api.deleteCharacter(item.id); else await api.deleteLocation(item.id); await refreshLibrary(); notify('Registro removido da biblioteca.') } catch (error) { notify(errorMessage(error)) } }} onUploadAngle={uploadCharacterAngle} onUploadPlace={uploadPlacePhoto} />}

        {aba === 'configuracoes' && <section className="settings-page"><div className="panel-surface settings-form"><div className="panel-title-row"><div><span className="eyebrow">ACESSO E SEGURANÇA</span><h2>Configurações do estúdio</h2></div><KeyRound size={21} className="gold-icon" /></div><p className="lede">As chaves são gravadas no armazenamento configurado pelo backend. Esta tela mostra apenas o estado e a máscara devolvidos pela API.</p><div className="secret-row"><div className="secret-icon"><Sparkles size={17} /></div><label><b>Gemini API</b><span>{config?.gemini_model || 'gemini-helium'} · {config?.gemini_api_key.configured ? `Configurada ${config.gemini_api_key.mascara}` : 'Não configurada'}</span></label><input type="password" autoComplete="new-password" value={geminiKey} onChange={(event) => setGeminiKey(event.target.value)} placeholder="Nova chave Gemini" /></div><div className="secret-row"><div className="secret-icon"><AudioLines size={17} /></div><label><b>ElevenLabs</b><span>{config?.elevenlabs_api_key.configured ? `Configurada ${config.elevenlabs_api_key.mascara}` : 'Não configurada'}</span></label><input type="password" autoComplete="new-password" value={elevenKey} onChange={(event) => setElevenKey(event.target.value)} placeholder="Nova chave ElevenLabs" /></div><div className="settings-save-row"><span><ShieldCheck size={15} /> Nunca exibimos o valor salvo novamente.</span><button className="button button-primary" onClick={() => void saveSettings()} disabled={savingConfig}>{savingConfig ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Salvar chaves</button></div></div><div className="panel-surface runtime-card"><span className="eyebrow">MÁQUINA DE PRODUÇÃO</span><h3>Engine local</h3><div className="runtime-status"><i className={online ? 'online' : ''} /><div><b>ComfyUI</b><span>{online ? 'Engine local respondendo' : 'Sem conexão com o engine'}</span></div></div><div className="runtime-status"><i className={wsOnline ? 'online' : ''} /><div><b>Canal de fila</b><span>{wsOnline ? 'Atualização ao vivo conectada' : 'Reconectando automaticamente'}</span></div></div><div className="runtime-status"><i className={pendingCount ? 'busy' : 'online'} /><div><b>Fila</b><span>{pendingCount ? `${pendingCount} trabalho(s) pendente(s)` : 'Sem trabalhos ativos'}</span></div></div><div className="colab-reminder"><CircleHelp size={17} /><span>Ao terminar no Colab, use <b>Disconnect and delete runtime</b> para encerrar a sessão com segurança.</span></div></div></section>}

        <footer className="workspace-footer"><span>NovelaStudio H3 · Direção visual em primeiro plano</span><span><Cloud size={14} /> Persistência ativa · Google Drive / armazenamento local</span></footer>
      </main>

      <aside className="queue-dock" aria-label="Fila e galeria"><div className="queue-head"><div className="queue-title"><div className="queue-icon"><Activity size={17} /></div><div><b>Fila & Galeria</b><span>{pendingCount ? `${pendingCount} em processamento` : `${takes.length} takes nesta sessão`}</span></div></div><div className={`socket-pill ${wsOnline ? 'connected' : ''}`}><span />{wsOnline ? 'AO VIVO' : 'OFFLINE'}</div></div>{activeTake && <div className="active-job"><div className="active-job-top"><span className="processing-orbit"><LoaderCircle size={14} /></span><b>{activeTake.titulo}</b><span className="job-state">GERANDO</span></div><div className="progress-track"><i style={{ width: `${activeTake.progresso || 22}%` }} /></div><div className="job-foot"><span>Renderização sequencial MiniMax H3</span><span>{activeTake.progresso || 22}%</span></div></div>}<div className="gallery-list">{takes.map((take, index) => <GalleryItem key={`${take.id}-${index}`} take={take} onContinue={() => void continueFrom(take)} onRegenerate={(same) => { const nextSeed = same && take.seed ? take.seed : Math.floor(Math.random() * 2_000_000_000) + 1; const previousPrompt = take.prompt_usado || take.prompt_original || prompt; const mode = take.workflow === 'omni' ? 'omni' : 'i2v'; setAba(mode); setSeed(nextSeed); setPrompt(previousPrompt); void enqueue(mode, previousPrompt, nextSeed, `Regeração · Take ${String(take.take).padStart(2, '0')}`) }} />)}{!takes.length && !jobs.length && <div className="queue-empty"><span className="empty-play"><Play size={13} fill="currentColor" /></span><span>Os takes concluídos e o progresso aparecem aqui.</span></div>}</div><button className="queue-add" onClick={() => setShowWorkflow(true)}><Plus size={14} /> Preparar workflow de geração</button></aside>

      {showWorkflow && <WorkflowModal mode={aba === 'omni' ? 'omni' : 'i2v'} config={workflow} onClose={() => setShowWorkflow(false)} onSave={(value) => { if (aba === 'omni') { setWorkflowOmni(value); localStorage.setItem('novela-workflow-omni', JSON.stringify(value)) } else { setWorkflowI2v(value); localStorage.setItem('novela-workflow-i2v', JSON.stringify(value)) } setShowWorkflow(false); notify('Workflow e mapeamentos salvos neste navegador.') }} />}
      {optimization && <OptimizationModal original={prompt} optimized={optimization.prompt_otimizado} warnings={optimization.avisos} onClose={() => setOptimization(null)} onApply={() => { setPromptBeforeOptimization(prompt); setPrompt(optimization.prompt_otimizado); setOptimization(null); notify('Prompt otimizado aplicado. Você pode restaurar o original no campo de prompt.') }} />}
      {toast && <div className="toast"><span>{toast}</span><button onClick={() => setToast('')} aria-label="Fechar aviso"><X size={15} /></button></div>}
    </div>
  )
}

function NavButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return <button className={`nav-button ${active ? 'selected' : ''}`} onClick={onClick}>{icon}{children}</button>
}

function FrameUpload({ label, description, current, onChange }: { label: string; description: string; current: string; onChange: (file?: File) => void }) {
  return <label className={`frame-upload ${current ? 'has-frame' : ''}`}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => onChange(event.target.files?.[0])} /><div className="frame-art"><span className="frame-corner tl" /><span className="frame-corner tr" /><span className="frame-corner bl" /><span className="frame-corner br" />{current.startsWith('blob:') ? <img src={current} alt={label} /> : <div className="frame-placeholder">{current ? <Check size={23} /> : <ImagePlus size={23} />}<span>{current ? 'Imagem pronta no ComfyUI' : 'Solte uma imagem ou clique para buscar'}</span></div>}<div className="frame-index">{current ? 'CARREGADO' : 'FRAME · 01'}</div></div><div className="frame-caption"><div><b>{label}</b><span>{description}</span></div><Upload size={15} /></div></label>
}

function FieldSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return <label className="select-field"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
}

function ReferencePicker({ cast, locations, selected, onToggle, onAllocate, allocated, includeAnchors, onAnchors }: { cast: Entidade[]; locations: Entidade[]; selected: ReferenciaEscolhida[]; onToggle: (ref: ReferenciaEscolhida) => void; onAllocate: () => void; allocated: ReferenciaAlocada[]; includeAnchors: boolean; onAnchors: (value: boolean) => void }) {
  return <div className="reference-section"><div className="section-heading"><div><span className="eyebrow">BIBLIOTECA VISUAL</span><h3>Referências do take <span className="ref-counter">{selected.length}/9</span></h3></div><button className="button button-quiet compact" onClick={onAllocate}><Layers3 size={14} /> Alocar @image</button></div><div className="reference-scroll">{cast.map((entity) => <ReferenceCharacter key={entity.id} entity={entity} selected={selected} onToggle={onToggle} />)}{locations.map((entity) => <ReferenceLocation key={entity.id} entity={entity} selected={selected} onToggle={onToggle} />)}{!cast.length && !locations.length && <div className="reference-empty"><Users size={17} /> Cadastre elenco ou locações para montar referências.</div>}</div><div className="reference-bottom"><label className="check-label"><input type="checkbox" checked={includeAnchors} onChange={(event) => onAnchors(event.target.checked)} /> Inserir prompts-âncora no texto</label>{allocated.length > 0 && <div className="allocated-slots">{allocated.map((ref) => <span key={ref.slot}><b>{ref.slot}</b>{ref.nome}</span>)}</div>}</div></div>
}

function ReferenceCharacter({ entity, selected, onToggle }: { entity: Entidade; selected: ReferenciaEscolhida[]; onToggle: (ref: ReferenciaEscolhida) => void }) {
  const photos = entity.fotos as Record<string, string>
  const [angle, setAngle] = useState<Angulo>(photos.close ? 'close' : angles.find((item) => photos[item]) || 'close')
  const active = selected.some((item) => item.tipo === 'elenco' && item.id === entity.id && item.angulo === angle)
  return <div className={`reference-card ${active ? 'chosen' : ''}`}><button className="reference-photo" onClick={() => onToggle({ tipo: 'elenco', id: entity.id, angulo: angle })}>{photos[angle] ? <div className="entity-thumb" style={{ backgroundImage: `url("${mediaUrl(photos[angle])}")` }} /> : <Users size={18} />}<span className="slot-badge">{active ? selected.findIndex((item) => item.id === entity.id && item.angulo === angle) + 1 : <Plus size={11} />}</span></button><div className="reference-info"><b>{entity.nome}</b><select value={angle} onChange={(event) => setAngle(event.target.value as Angulo)} aria-label={`Ângulo de ${entity.nome}`}>{angles.map((item) => <option key={item} value={item} disabled={!photos[item]}>{angleLabels[item]}{!photos[item] ? ' · sem foto' : ''}</option>)}</select></div></div>
}

function ReferenceLocation({ entity, selected, onToggle }: { entity: Entidade; selected: ReferenciaEscolhida[]; onToggle: (ref: ReferenciaEscolhida) => void }) {
  const photos = entity.fotos as string[]
  const [index, setIndex] = useState(0)
  const active = selected.some((item) => item.tipo === 'locacao' && item.id === entity.id && (item.indice_foto || 0) === index)
  return <div className={`reference-card ${active ? 'chosen' : ''}`}><button className="reference-photo location-photo" onClick={() => onToggle({ tipo: 'locacao', id: entity.id, indice_foto: index })}>{photos.length ? <div className="entity-thumb place-thumb" style={{ backgroundImage: `url("${mediaUrl(photos[index])}")` }} /> : <Film size={18} />}<span className="slot-badge">{active ? selected.findIndex((item) => item.id === entity.id && item.indice_foto === index) + 1 : <Plus size={11} />}</span></button><div className="reference-info"><b>{entity.nome}</b><select value={index} onChange={(event) => setIndex(Number(event.target.value))} aria-label={`Foto de ${entity.nome}`}><option value={0} disabled={!photos.length}>{photos.length ? 'Ref. 01' : 'Sem foto'}</option>{photos.slice(1).map((_, photoIndex) => <option key={photoIndex + 1} value={photoIndex + 1}>Ref. {String(photoIndex + 2).padStart(2, '0')}</option>)}</select></div></div>
}

function SceneCard({ take, onChange, onEnqueue }: { take: TakeRoteiro; onChange: (take: TakeRoteiro) => void; onEnqueue: () => void }) {
  return <article className="scene-card"><div className="scene-card-top"><span className="take-number">TAKE {String(take.ordem).padStart(2, '0')}</span><span className="workflow-tag">{take.tipo_workflow.replaceAll('_', ' ')}</span><button className="icon-button tiny" onClick={onEnqueue} title="Enviar take revisado para a fila"><Send size={14} /></button></div><input className="scene-title-input" value={take.titulo} onChange={(event) => onChange({ ...take, titulo: event.target.value })} /><textarea value={take.prompt_visual} rows={4} onChange={(event) => onChange({ ...take, prompt_visual: event.target.value })} /><div className="scene-card-meta"><span>{take.movimento} · ~{take.duracao_estimada_s}s</span>{take.fala_ptbr && <span className="dialogue-preview">“{take.fala_ptbr}”</span>}</div><div className="scene-ref-row">{take.referencias_sugeridas.map((ref) => <span key={ref}>{ref}</span>)}</div></article>
}

function LibraryPage({ cast, locations, kind, setKind, editing, name, setName, anchor, setAnchor, voiceId, setVoiceId, saving, onSave, onEdit, onCancel, onDelete, onUploadAngle, onUploadPlace }: { cast: Entidade[]; locations: Entidade[]; kind: 'character' | 'location'; setKind: (kind: 'character' | 'location') => void; editing: Entidade | null; name: string; setName: (value: string) => void; anchor: string; setAnchor: (value: string) => void; voiceId: string; setVoiceId: (value: string) => void; saving: boolean; onSave: () => void; onEdit: (item: Entidade, kind: 'character' | 'location') => void; onCancel: () => void; onDelete: (item: Entidade, kind: 'character' | 'location') => void; onUploadAngle: (id: string, angle: Angulo, file?: File) => void; onUploadPlace: (id: string, file?: File) => void }) {
  const items = kind === 'character' ? cast : locations
  return <section className="library-layout"><div className="library-main"><div className="library-switch"><button className={kind === 'character' ? 'active' : ''} onClick={() => { setKind('character'); onCancel() }}><Users size={16} /> Elenco <span>{cast.length}</span></button><button className={kind === 'location' ? 'active' : ''} onClick={() => { setKind('location'); onCancel() }}><Film size={16} /> Locações <span>{locations.length}</span></button></div><div className="library-grid">{items.map((item) => <article className="library-card" key={item.id}><div className="library-card-head"><div className="library-avatar">{kind === 'character' ? <Users size={20} /> : <Film size={20} />}</div><div><h3>{item.nome}</h3><span>{kind === 'character' ? 'PERSONAGEM' : 'CENÁRIO'} · {Object.keys(item.fotos || {}).length || (item.fotos as string[]).length || 0} referências</span></div><div className="entity-actions"><button className="icon-button tiny" title="Editar" onClick={() => onEdit(item, kind)}><Pencil size={14} /></button><button className="icon-button tiny danger-hover" title="Remover" onClick={() => void onDelete(item, kind)}><Trash2 size={14} /></button></div></div><p className="anchor-preview">{item.prompt_ancora_en}</p>{kind === 'character' ? <div className="angle-grid">{angles.map((angle) => { const photos = item.fotos as Record<string, string>; return <label className={`angle-slot ${photos[angle] ? 'filled' : ''}`} key={angle}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void onUploadAngle(item.id, angle, event.target.files?.[0])} /><span>{photos[angle] ? <Check size={13} /> : <Plus size={13} />}</span>{angleLabels[angle]}</label> })}</div> : <div className="location-photos">{(item.fotos as string[]).map((photo, index) => <span key={`${photo}-${index}`}>REF {String(index + 1).padStart(2, '0')}</span>)}<label className="add-location-photo"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void onUploadPlace(item.id, event.target.files?.[0])} /><Plus size={13} /> Foto ampla</label></div>}{kind === 'character' && item.elevenlabs_voice_id && <div className="voice-tag"><Mic2 size={12} /> Voz vinculada · {item.elevenlabs_voice_id}</div>}</article>)}{!items.length && <div className="library-empty"><div><Users size={22} /></div><b>Seu acervo começa aqui</b><span>Cadastre personagens e cenários para manter a continuidade visual.</span></div>}</div></div><aside className="panel-surface entity-form"><span className="eyebrow">{editing ? 'EDITAR REGISTRO' : 'NOVO REGISTRO'}</span><h2>{editing ? 'Atualize a ficha' : kind === 'character' ? 'Adicionar personagem' : 'Adicionar locação'}</h2><div className="form-tabs"><button className={kind === 'character' ? 'active' : ''} onClick={() => { setKind('character'); onCancel() }}>Personagem</button><button className={kind === 'location' ? 'active' : ''} onClick={() => { setKind('location'); onCancel() }}>Locação</button></div><label className="form-field"><span>Nome em tela</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder={kind === 'character' ? 'Ex.: Alana' : 'Ex.: Estação Central'} /></label><label className="form-field"><span>{kind === 'character' ? 'Descrição física âncora · inglês' : 'Descrição do cenário · inglês'}</span><textarea value={anchor} onChange={(event) => setAnchor(event.target.value)} rows={6} placeholder={kind === 'character' ? 'A young Brazilian woman with warm brown skin, shoulder-length dark curls, a small scar above her left eyebrow…' : 'An old coastal train station at dawn, faded teal walls, humid air, warm sidelight…'} /></label>{kind === 'character' && <label className="form-field"><span>Voice ID ElevenLabs · opcional</span><input value={voiceId} onChange={(event) => setVoiceId(event.target.value)} placeholder="Ex.: voice_id" /></label>}<div className="form-tip"><ShieldCheck size={15} /><span>Fotos de referência são guardadas em Elenco/ ou Locações/ no armazenamento do projeto.</span></div><div className="entity-form-actions"><button className="button button-secondary" onClick={onCancel}>Limpar</button><button className="button button-primary" onClick={onSave} disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}{editing ? 'Salvar alterações' : 'Criar ficha'}</button></div></aside></section>
}

function WorkflowModal({ mode, config, onClose, onSave }: { mode: 'i2v' | 'omni'; config: WorkflowConfig; onClose: () => void; onSave: (value: WorkflowConfig) => void }) {
  const [workflowText, setWorkflowText] = useState(JSON.stringify(config.workflow, null, 2))
  const [bindings, setBindings] = useState<Record<string, { node_id: string; input_name: string }>>(config.bindings)
  const [key, setKey] = useState('prompt')
  const [node, setNode] = useState('')
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  function save() {
    try {
      const parsed: unknown = JSON.parse(workflowText)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('O workflow precisa ser um objeto JSON de nós.')
      if (!Object.keys(bindings).length) throw new Error('Adicione pelo menos um mapeamento de campo.')
      onSave({ workflow: parsed as WorkflowConfig['workflow'], bindings })
    } catch (reason) { setError(errorMessage(reason)) }
  }
  async function loadFile(file?: File) {
    if (!file) return
    try { setWorkflowText(await file.text()); setError('') } catch { setError('Não foi possível ler o arquivo JSON.') }
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="modal workflow-modal" role="dialog" aria-modal="true" aria-labelledby="workflow-title"><div className="modal-head"><div><span className="eyebrow">COMFYUI · {mode.toUpperCase()}</span><h2 id="workflow-title">Configurar workflow</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><p className="modal-intro">Importe um workflow exportado em JSON e associe as entradas usadas pelo estúdio. O arquivo permanece neste navegador.</p><label className="workflow-file button button-secondary"><Upload size={15} /> Importar JSON<input type="file" accept=".json,application/json" onChange={(event) => void loadFile(event.target.files?.[0])} /></label><label className="form-field"><span>Workflow ComfyUI em JSON</span><textarea className="json-editor" value={workflowText} onChange={(event) => setWorkflowText(event.target.value)} rows={10} spellCheck={false} /></label><div className="mapping-builder"><b>Mapeamento de entradas</b><div className="mapping-controls"><select value={key} onChange={(event) => setKey(event.target.value)}>{mapKeys.map((value) => <option key={value}>{value}</option>)}</select><input value={node} onChange={(event) => setNode(event.target.value)} placeholder="ID do nó" /><input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Nome da entrada" /><button className="icon-button" onClick={() => { if (!node.trim() || !input.trim()) { setError('Informe ID do nó e nome da entrada.'); return }; setBindings((current) => ({ ...current, [key]: { node_id: node.trim(), input_name: input.trim() } })); setError('') }} title="Adicionar mapeamento"><Plus size={16} /></button></div><div className="mapping-list">{Object.entries(bindings).map(([name, value]) => <div key={name}><code>{name}</code><span>nó {value.node_id} · {value.input_name}</span><button onClick={() => setBindings((current) => { const next = { ...current }; delete next[name]; return next })}><X size={13} /></button></div>)}</div></div>{error && <p className="error-line">{error}</p>}<div className="modal-actions"><button className="button button-secondary" onClick={onClose}>Cancelar</button><button className="button button-primary" onClick={save}><Check size={15} /> Salvar workflow</button></div></section></div>
}

function OptimizationModal({ original, optimized, warnings, onClose, onApply }: { original: string; optimized: string; warnings: string[]; onClose: () => void; onApply: () => void }) {
  return <div className="modal-backdrop" role="presentation"><section className="modal optimization-modal" role="dialog" aria-modal="true" aria-labelledby="optimization-title"><div className="modal-head"><div><span className="eyebrow">DIRETOR IA · PRÉ-VISUALIZAÇÃO</span><h2 id="optimization-title">Revise antes de aplicar</h2></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div>{warnings.length > 0 && <div className="warning-box"><CircleHelp size={17} /><div>{warnings.map((warning) => <p key={warning}>{warning}</p>)}</div></div>}<div className="diff-grid"><article><span>ORIGINAL</span><p>{original}</p></article><article className="optimized-copy"><span>OTIMIZADO · SUGESTÃO</span><p>{optimized}</p></article></div><div className="modal-actions"><button className="button button-secondary" onClick={onClose}>Manter original</button><button className="button button-primary" onClick={onApply}><Check size={15} /> Aplicar prompt otimizado</button></div></section></div>
}

function GalleryItem({ take, onContinue, onRegenerate }: { take: TakeSalvo; onContinue: () => void; onRegenerate: (same: boolean) => void }) {
  return <article className="gallery-item"><div className="gallery-thumb"><video src={mediaUrl(take.output_video_path)} preload="metadata" controls playsInline /><span><Play size={12} fill="currentColor" /></span></div><div className="gallery-info"><div><b>Cap. {String(take.capitulo).padStart(2, '0')} · Cena {String(take.cena).padStart(2, '0')} · Take {String(take.take).padStart(2, '0')}</b><span>Seed {take.seed ?? '—'} · {new Date(take.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></div><details className="gallery-menu"><summary aria-label="Ações do take"><ChevronDown size={14} /></summary><div><button onClick={onContinue}><RefreshCw size={13} /> Continuar do último frame</button><button onClick={() => onRegenerate(true)}><Aperture size={13} /> Regerar com mesma seed</button><button onClick={() => onRegenerate(false)}><Sparkles size={13} /> Regerar com nova seed</button></div></details></div><div className="gallery-actions"><button onClick={onContinue}><RefreshCw size={12} /> Continuar</button><button onClick={() => onRegenerate(true)}>Mesma seed</button><button onClick={() => onRegenerate(false)}>Nova seed</button></div></article>
}

function heading(aba: Aba) { return ({ i2v: 'Construa a próxima cena.', omni: 'Dê voz à continuidade.', diretor: 'Encontre o ritmo da história.', biblioteca: 'Um elenco. Muitos capítulos.', configuracoes: 'Seu estúdio, suas regras.' })[aba] }
function formatSeconds(value: number) { return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}${value % 1 ? `.${String(Math.round(value % 1 * 10))}` : ''}` }
function resolutionDimensions(resolution: string, ratio: '16:9' | '9:16'): [number, number] {
  const sizes: Record<string, [number, number]> = { '480p': [864, 480], '720p': [1280, 704], '1080p': [1920, 1088] }
  const dimensions = sizes[resolution] || sizes['720p']
  return ratio === '9:16' ? [dimensions[1], dimensions[0]] : dimensions
}
function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Algo deu errado. Tente novamente.' }

export default App
