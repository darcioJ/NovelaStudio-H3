import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Aperture,
  AudioLines,
  BookOpen,
  ChevronDown,
  Film,
  ImagePlus,
  LoaderCircle,
  Mic2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  Volume2,
  VolumeX,
  Move,
  ChevronRight,
} from "lucide-react";
import TopBar from "./components/TopBar";
import LeftToolbar from "./components/LeftToolbar";
import StagePreview from "./components/StagePreview";
import RightAssistantPanel from "./components/RightAssistantPanel";
import TimelineBar from "./components/TimelineBar";
import CastLibraryView from "./components/CastLibraryView";
import SettingsView from "./components/SettingsView";
import { DropSurface, FieldSelect, FrameUpload } from "./components/MediaInputs";
import { ReferencePicker } from "./components/ReferencePicker";
import { SceneCard, TimelineTake } from "./components/TakeCards";
import { OptimizationModal, WorkflowModal } from "./components/WorkflowModals";
import { errorMessage, formatSeconds, referencePreview, resolutionDimensions } from "./components/formatters";
import { api, mediaUrl, takeFromResponse, wsQueueUrl } from "./services/api";
import type {
  Aba,
  Angulo,
  CalculoFrames,
  Entidade,
  ReferenciaAlocada,
  ReferenciaEscolhida,
  TakeRoteiro,
  TakeSalvo,
  TrabalhoFila,
  WorkflowConfig,
} from "./types";

const angleLabels: Record<Angulo, string> = {
  close: "Close",
  frente: "Frente",
  perfil: "Perfil",
  costas: "Costas",
};
const blankWorkflow = (): WorkflowConfig => ({ workflow: {}, bindings: {} });


interface UploadReference {
  slot: number;
  arquivoLocal: string;
  comfyName: string;
  previewUrl: string;
  nome: string;
}

function fromStorage(key: string): WorkflowConfig {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as WorkflowConfig) : blankWorkflow();
  } catch {
    return blankWorkflow();
  }
}

function App() {
  const [aba, setAba] = useState<Aba>("i2v");
  const [cast, setCast] = useState<Entidade[]>([]);
  const [locations, setLocations] = useState<Entidade[]>([]);
  const [online, setOnline] = useState(false);
  const [wsOnline, setWsOnline] = useState(false);
  const [toast, setToast] = useState("");
  const [jobs, setJobs] = useState<TrabalhoFila[]>([]);
  const [takes, setTakes] = useState<TakeSalvo[]>([]);
  const [workflowI2v, setWorkflowI2v] = useState<WorkflowConfig>(() =>
    fromStorage("novela-workflow-i2v"),
  );
  const [workflowOmni, setWorkflowOmni] = useState<WorkflowConfig>(() =>
    fromStorage("novela-workflow-omni"),
  );
  const [showWorkflow, setShowWorkflow] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [promptBeforeOptimization, setPromptBeforeOptimization] = useState<
    string | null
  >(null);
  const [seed, setSeed] = useState(
    () => Math.floor(Math.random() * 2_000_000_000) + 1,
  );
  const [resolucao, setResolucao] = useState("720p");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("16:9");
  const [movimento, setMovimento] = useState("medio");
  const [duracao, setDuracao] = useState(5);
  const [capitulo, setCapitulo] = useState(1);
  const [cena, setCena] = useState(1);
  const [firstFrame, setFirstFrame] = useState("");
  const [lastFrame, setLastFrame] = useState("");
  const [firstFrameFile, setFirstFrameFile] = useState("");
  const [lastFrameFile, setLastFrameFile] = useState("");
  const [activeFrame, setActiveFrame] = useState<"first" | "last">("first");
  const [selectedTake, setSelectedTake] = useState<TakeSalvo | null>(null);
  const [muted, setMuted] = useState(true);
  const [omniUploads, setOmniUploads] = useState<
    Record<number, UploadReference>
  >({});
  const [audioPath, setAudioPath] = useState("");
  const [audioComfyName, setAudioComfyName] = useState("");
  const [audioCalc, setAudioCalc] = useState<CalculoFrames | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [ttsText, setTtsText] = useState("");
  const [chosenRefs, setChosenRefs] = useState<ReferenciaEscolhida[]>([]);
  const [allocatedRefs, setAllocatedRefs] = useState<ReferenciaAlocada[]>([]);
  const [includeAnchors, setIncludeAnchors] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [optimization, setOptimization] = useState<{
    prompt_otimizado: string;
    avisos: string[];
  } | null>(null);

  const [sceneDescription, setSceneDescription] = useState("");
  const [sceneTakes, setSceneTakes] = useState<TakeRoteiro[]>([]);
  const [sceneBusy, setSceneBusy] = useState(false);
  const [entityKind, setEntityKind] = useState<"character" | "location">(
    "character",
  );
  const [editing, setEditing] = useState<Entidade | null>(null);
  const [entityName, setEntityName] = useState("");
  const [anchor, setAnchor] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [savingEntity, setSavingEntity] = useState(false);
  const [selectedVoiceCharacter, setSelectedVoiceCharacter] = useState("");
  const [config, setConfig] = useState<{
    gemini_api_key: { configured: boolean; mascara: string | null };
    elevenlabs_api_key: { configured: boolean; mascara: string | null };
    gemini_model: string;
  } | null>(null);
  const [geminiKey, setGeminiKey] = useState("");
  const [elevenKey, setElevenKey] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  const refreshLibrary = useCallback(async () => {
    try {
      const [characters, places] = await Promise.all([
        api.cast(),
        api.locations(),
      ]);
      setCast(characters);
      setLocations(places);
    } catch (error) {
      notify(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
    void api
      .takes()
      .then(setTakes)
      .catch(() => undefined);
    if (!localStorage.getItem("novela-workflow-i2v"))
      void api
        .workflow("i2v")
        .then((value) =>
          setWorkflowI2v({
            workflow: value.workflow,
            bindings: value.bindings,
          }),
        )
        .catch((error) => notify(errorMessage(error)));
    if (!localStorage.getItem("novela-workflow-omni"))
      void api
        .workflow("omni")
        .then((value) =>
          setWorkflowOmni({
            workflow: value.workflow,
            bindings: value.bindings,
          }),
        )
        .catch((error) => notify(errorMessage(error)));
    void api
      .health()
      .then((result) => setOnline(result.comfyui === "conectado"))
      .catch(() => setOnline(false));
    const timer = window.setInterval(() => {
      void api
        .health()
        .then((result) => setOnline(result.comfyui === "conectado"))
        .catch(() => setOnline(false));
    }, 12000);
    return () => window.clearInterval(timer);
  }, [refreshLibrary]);

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retryTimer = 0;
    let retry = 0;
    let cancelled = false;
    const connect = () => {
      if (cancelled) return;
      socket = new WebSocket(wsQueueUrl());
      socket.onopen = () => {
        setWsOnline(true);
        retry = 0;
      };
      socket.onclose = () => {
        setWsOnline(false);
        if (!cancelled)
          retryTimer = window.setTimeout(
            connect,
            Math.min(7000, 600 * 2 ** retry++),
          );
      };
      socket.onerror = () => socket?.close();
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as {
            status?: string;
            mensagem?: string;
            take?: TakeSalvo | null;
            progresso?: number;
          };
          if (!data.status || data.status === "conectado") return;
          setJobs((current) => {
            const index = current.findIndex(
              (item) => item.status === "executando",
            );
            if (index < 0) return current;
            const next = [...current];
            next[index] = {
              ...next[index],
              status:
                data.status === "concluido"
                  ? "concluido"
                  : data.status === "erro"
                    ? "erro"
                    : "executando",
              progresso: data.progresso ?? next[index].progresso,
              mensagem: data.mensagem,
              take: data.take || next[index].take,
            };
            return next;
          });
        } catch {
          /* ignora evento inválido */
        }
      };
    };
    connect();
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  function notify(message: string) {
    setToast(message);
  }

  async function uploadFrame(file: File, final = false) {
    try {
      const result = await api.upload(file);
      const comfyName = result.subfolder_comfyui
        ? `${result.subfolder_comfyui}/${result.nome_comfyui}`
        : result.nome_comfyui;
      if (final) {
        setLastFrame(comfyName);
        setLastFrameFile(URL.createObjectURL(file));
      } else {
        setFirstFrame(comfyName);
        setFirstFrameFile(URL.createObjectURL(file));
      }
      notify(
        final
          ? "Frame final enviado ao ComfyUI."
          : "Frame inicial enviado ao ComfyUI.",
      );
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  async function uploadOmniReference(file: File, requestedSlot?: number) {
    if (
      !/^image\/(png|jpeg|webp)$/.test(file.type) &&
      !/\.(png|jpe?g|webp)$/i.test(file.name)
    ) {
      notify("Use uma imagem PNG, JPG ou WebP como referência.");
      return;
    }
    const occupied = new Set(Object.keys(omniUploads).map(Number));
    const slot =
      requestedSlot ||
      Array.from({ length: 9 }, (_, index) => index + 1).find(
        (index) => !occupied.has(index),
      );
    if (!slot) {
      notify("As nove referências Omni já estão preenchidas.");
      return;
    }
    try {
      const result = await api.upload(file);
      const comfyName = result.subfolder_comfyui
        ? `${result.subfolder_comfyui}/${result.nome_comfyui}`
        : result.nome_comfyui;
      setOmniUploads((current) => ({
        ...current,
        [slot]: {
          slot,
          arquivoLocal: result.arquivo_local,
          comfyName,
          previewUrl: URL.createObjectURL(file),
          nome: file.name,
        },
      }));
      notify(`Imagem enviada para @image${slot}.`);
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  async function prepareReferences(
    promptValue: string,
    includeUploads: boolean,
  ) {
    let nextPrompt = promptValue;
    let libraryRefs: ReferenciaAlocada[] = [];
    if (chosenRefs.length) {
      const result = await api.allocate(
        chosenRefs,
        promptValue,
        includeAnchors,
      );
      libraryRefs = result.referencias;
      nextPrompt = result.prompt;
    }
    const uploads = includeUploads ? Object.values(omniUploads) : [];
    const occupied = new Set(uploads.map((item) => item.slot));
    let nextSlot = 1;
    const remappedLibrary = libraryRefs.map((item) => {
      while (occupied.has(nextSlot)) nextSlot += 1;
      const slot = nextSlot++;
      occupied.add(slot);
      return { ...item, slot: `@image${slot}` };
    });
    const directRefs: ReferenciaAlocada[] = uploads.map((item) => ({
      slot: `@image${item.slot}`,
      origem: "upload",
      entity_id: `upload-${item.slot}`,
      nome: item.nome,
      path: item.arquivoLocal,
      prompt_ancora_en: "",
      comfy_valor: item.comfyName,
    }));
    return {
      referencias: [...remappedLibrary, ...directRefs].sort(
        (a, b) => Number(a.slot.slice(6)) - Number(b.slot.slice(6)),
      ),
      prompt: nextPrompt,
    };
  }

  async function uploadAudio(file: File) {
    setAudioBusy(true);
    try {
      const result = await api.upload(file);
      const calculated = await api.frames(result.arquivo_local);
      setAudioPath(result.arquivo_local);
      setAudioComfyName(result.nome_comfyui);
      setAudioCalc(calculated);
      notify("Áudio carregado e duração calculada.");
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setAudioBusy(false);
    }
  }

  async function generateAudio() {
    if (!ttsText.trim()) {
      notify("Escreva a fala em PT-BR antes de gerar o áudio.");
      return;
    }
    setAudioBusy(true);
    try {
      const result = await api.eleven({
        modo: "tts",
        personagem_id: selectedVoiceCharacter || undefined,
        texto: ttsText,
      });
      setAudioPath(result.arquivo_local);
      setAudioCalc(result.metadados);
      // O backend sincroniza o áudio TTS com a pasta de entrada do ComfyUI.
      setAudioComfyName(result.nome_comfyui);
      notify("Áudio ElevenLabs gerado e duração calculada.");
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setAudioBusy(false);
    }
  }

  function toggleRef(ref: ReferenciaEscolhida) {
    const exists = chosenRefs.some(
      (item) =>
        item.tipo === ref.tipo &&
        item.id === ref.id &&
        item.angulo === ref.angulo &&
        item.indice_foto === ref.indice_foto,
    );
    if (exists) {
      setChosenRefs((items) =>
        items.filter(
          (item) =>
            !(
              item.tipo === ref.tipo &&
              item.id === ref.id &&
              item.angulo === ref.angulo &&
              item.indice_foto === ref.indice_foto
            ),
        ),
      );
      setAllocatedRefs([]);
    } else if (
      chosenRefs.length +
        (aba === "omni" ? Object.keys(omniUploads).length : 0) >=
      9
    )
      notify("O Modo Omni aceita até nove referências por take.");
    else {
      setChosenRefs((items) => [...items, ref]);
      setAllocatedRefs([]);
    }
  }

  async function allocate() {
    if (
      !chosenRefs.length &&
      (aba !== "omni" || !Object.keys(omniUploads).length)
    ) {
      setAllocatedRefs([]);
      return;
    }
    try {
      const result = await prepareReferences(prompt, aba === "omni");
      setAllocatedRefs(result.referencias);
      if (includeAnchors) setPrompt(result.prompt);
      notify(
        `${result.referencias.length} referências prontas em @image1–@image${result.referencias.length}.`,
      );
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  function bindingsFor(
    mode: "i2v" | "omni",
    seedValue: number,
    promptValue: string,
    refs: ReferenciaAlocada[],
    audioFrames?: CalculoFrames,
  ) {
    const current = mode === "i2v" ? workflowI2v : workflowOmni;
    const [width, height] = resolutionDimensions(resolucao, aspectRatio);
    const values: Record<string, unknown> = {
      prompt: promptValue,
      first_frame: firstFrame,
      last_frame: lastFrame || undefined,
      audio: audioComfyName,
      total_frames:
        mode === "omni"
          ? audioFrames?.total_frames
          : Math.round(24 * duracao) + 1,
      seed: seedValue,
      fps: 24,
      width,
      height,
      resolution: resolucao,
      aspect_ratio: aspectRatio,
      movement: movimento,
    };
    refs.forEach((ref) => {
      values[`image${ref.slot.slice("@image".length)}`] =
        ref.comfy_valor || ref.path;
    });
    const mapped: Record<
      string,
      { node_id: string; input_name: string; value: unknown }
    > = {};
    Object.entries(current.bindings).forEach(([key, target]) => {
      if (values[key] !== undefined && values[key] !== null)
        mapped[key] = { ...target, value: values[key] };
    });
    return mapped;
  }

  async function enqueue(
    mode: "i2v" | "omni",
    overridePrompt?: string,
    overrideSeed?: number,
    overrideTitle?: string,
  ) {
    const activeWorkflow = mode === "i2v" ? workflowI2v : workflowOmni;
    if (!Object.keys(activeWorkflow.workflow).length) {
      setShowWorkflow(true);
      notify(
        "Carregue o JSON do workflow ComfyUI em Configurar workflow para este modo.",
      );
      return;
    }
    let effectivePrompt = overridePrompt ?? prompt;
    let refs = allocatedRefs;
    if (
      chosenRefs.length ||
      (mode === "omni" && Object.keys(omniUploads).length)
    ) {
      try {
        const result = await prepareReferences(
          effectivePrompt,
          mode === "omni",
        );
        refs = result.referencias;
        setAllocatedRefs(refs);
        if (includeAnchors && chosenRefs.length) {
          effectivePrompt = result.prompt;
          if (!overridePrompt) setPrompt(result.prompt);
        }
      } catch (error) {
        notify(errorMessage(error));
        return;
      }
    }
    if (mode === "i2v" && !firstFrame) {
      notify("Envie um frame inicial antes de gerar I2V.");
      return;
    }
    if (mode === "omni" && refs.length === 0) {
      notify(
        "Selecione pelo menos uma referência do elenco ou das locações para o modo Omni.",
      );
      return;
    }
    if (mode === "omni" && (!audioPath || !audioCalc)) {
      notify("Envie ou gere um áudio para calcular duração e frames do Omni.");
      return;
    }
    const seedValue = overrideSeed ?? seed;
    const title =
      overrideTitle ||
      (mode === "omni" ? "Take Omni · Ref2VA" : "Take I2V · Primeiro Frame");
    const jobId = crypto.randomUUID();
    setJobs((current) => [
      { id: jobId, titulo: title, status: "executando", progresso: 8 },
      ...current,
    ]);
    const payload: Record<string, unknown> = {
      modo: mode,
      workflow: activeWorkflow.workflow,
      bindings: bindingsFor(
        mode,
        seedValue,
        effectivePrompt,
        refs,
        audioCalc || undefined,
      ),
      capitulo,
      cena,
      seed: seedValue,
      prompt_original: prompt,
      prompt_usado: effectivePrompt,
      fps: 24,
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
      ...(mode === "omni" ? { audio_path: audioPath } : {}),
    };
    try {
      setJobs((current) =>
        current.map((job) =>
          job.id === jobId ? { ...job, progresso: 30 } : job,
        ),
      );
      const response = await api.generate(payload);
      const take = takeFromResponse(response);
      setJobs((current) =>
        current.map((job) =>
          job.id === jobId
            ? { ...job, status: "concluido", progresso: 100, take }
            : job,
        ),
      );
      if (take) {
        setTakes((current) => [take, ...current]);
        setSelectedTake(take);
      }
      setSeed(Math.floor(Math.random() * 2_000_000_000) + 1);
      notify("Take concluído e salvo na galeria.");
    } catch (error) {
      const message = errorMessage(error);
      setJobs((current) =>
        current.map((job) =>
          job.id === jobId
            ? { ...job, status: "erro", mensagem: message }
            : job,
        ),
      );
      notify(message);
    }
  }

  async function optimizePrompt() {
    if (!prompt.trim()) {
      notify("Escreva um prompt antes de pedir a otimização.");
      return;
    }
    setOptimizing(true);
    try {
      const result = await api.optimize(prompt);
      setOptimization({
        prompt_otimizado: result.prompt_otimizado,
        avisos: result.avisos,
      });
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setOptimizing(false);
    }
  }

  async function continueFrom(take: TakeSalvo) {
    try {
      const result = await api.continueFrame(take.output_video_path);
      setFirstFrame(result.nome_comfyui || result.nome);
      const folder = take.output_video_path.replace(/[^/]+$/, "");
      setFirstFrameFile(mediaUrl(`${folder}${result.nome}`));
      setSelectedTake(null);
      setActiveFrame("first");
      setAba("i2v");
      notify(
        "Último frame extraído e enviado. Ele está selecionado como frame inicial.",
      );
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  async function planScene() {
    if (!sceneDescription.trim()) {
      notify("Descreva a cena em PT-BR primeiro.");
      return;
    }
    setSceneBusy(true);
    try {
      const entities = [...cast, ...locations].map((item) => ({
        id: item.id,
        nome: item.nome,
        tipo: "entidade",
        prompt_ancora_en: item.prompt_ancora_en,
      }));
      const result = await api.breakScene(
        sceneDescription,
        entities,
        resolucao,
        aspectRatio,
      );
      setSceneTakes(result.takes);
      notify(
        `${result.takes.length} takes sugeridos. Revise os cartões antes de enviar à fila.`,
      );
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setSceneBusy(false);
    }
  }

  async function sendSceneBatch() {
    if (!sceneTakes.length) return;
    for (const take of [...sceneTakes].sort((a, b) => a.ordem - b.ordem)) {
      const mode = take.tipo_workflow === "Omni_Ref2VA_Audio" ? "omni" : "i2v";
      await enqueue(
        mode,
        take.prompt_visual,
        seed + take.ordem,
        `Cena · Take ${String(take.ordem).padStart(2, "0")} · ${take.titulo}`,
      );
    }
  }

  async function saveEntity() {
    if (!entityName.trim() || !anchor.trim()) {
      notify("Preencha o nome e o prompt-âncora.");
      return;
    }
    setSavingEntity(true);
    try {
      if (entityKind === "character") {
        if (editing)
          await api.updateCharacter(editing.id, entityName, anchor, voiceId);
        else await api.createCharacter(entityName, anchor, voiceId);
      } else if (editing)
        await api.updateLocation(editing.id, entityName, anchor);
      else await api.createLocation(entityName, anchor);
      setEditing(null);
      setEntityName("");
      setAnchor("");
      setVoiceId("");
      await refreshLibrary();
      notify(
        entityKind === "character" ? "Personagem salvo." : "Locação salva.",
      );
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setSavingEntity(false);
    }
  }

  function editEntity(item: Entidade, kind: "character" | "location") {
    setEntityKind(kind);
    setEditing(item);
    setEntityName(item.nome);
    setAnchor(item.prompt_ancora_en);
    setVoiceId(item.elevenlabs_voice_id || "");
  }

  async function uploadCharacterAngle(
    characterId: string,
    angle: Angulo,
    file?: File,
  ) {
    if (!file) return;
    try {
      await api.uploadCharacterPhoto(characterId, angle, file);
      await refreshLibrary();
      notify(`Foto ${angleLabels[angle].toLowerCase()} atualizada.`);
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  async function uploadPlacePhoto(placeId: string, file?: File) {
    if (!file) return;
    try {
      await api.uploadLocationPhoto(placeId, file);
      await refreshLibrary();
      notify("Foto de locação adicionada.");
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  async function loadConfig() {
    try {
      setConfig(await api.config());
    } catch (error) {
      notify(errorMessage(error));
    }
  }

  async function saveSettings() {
    setSavingConfig(true);
    try {
      const result = await api.saveConfig(
        geminiKey.trim() || undefined,
        elevenKey.trim() || undefined,
      );
      setConfig(result as typeof config);
      setGeminiKey("");
      setElevenKey("");
      notify("Configurações seguras atualizadas.");
    } catch (error) {
      notify(errorMessage(error));
    } finally {
      setSavingConfig(false);
    }
  }

  useEffect(() => {
    if (aba === "configuracoes" && !config) void loadConfig();
  }, [aba]);

  const pendingCount = jobs.filter((job) => job.status === 'pendente' || job.status === 'executando').length
  const activeTake = jobs.find((job) => job.status === 'executando')
  const modeWorkflow = aba === 'omni' ? workflowOmni : workflowI2v
  const moodRef = chosenRefs[0]
  const moodboardImage = moodRef ? referencePreview(moodRef, cast, locations) : ''
  const stageImage = aba === 'omni'
    ? Object.values(omniUploads)[0]?.previewUrl || moodboardImage
    : activeFrame === 'last' ? lastFrameFile : firstFrameFile

  function insertSilentTag() {
    const tag = '[SILENT FOOTAGE, NO DIALOGUE]'
    setPrompt((value) => value.includes(tag) ? value : `${tag}${value.trim() ? `\n\n${value}` : ''}`)
    notify('Trava de silêncio adicionada ao prompt.')
  }

  function clearScene() {
    setPrompt('')
    setFirstFrame(''); setLastFrame(''); setFirstFrameFile(''); setLastFrameFile('')
    setChosenRefs([]); setAllocatedRefs([]); setOmniUploads({}); setAudioPath(''); setAudioComfyName(''); setAudioCalc(null)
    setSelectedTake(null)
    notify('Cena limpa. Elenco, locações e takes salvos foram preservados.')
  }

  function regenerate(take: TakeSalvo, sameSeed: boolean) {
    const nextSeed = sameSeed && take.seed ? take.seed : Math.floor(Math.random() * 2_000_000_000) + 1
    const previousPrompt = take.prompt_usado || take.prompt_original || prompt
    const mode = take.workflow === 'omni' ? 'omni' : 'i2v'
    setAba(mode); setSeed(nextSeed); setPrompt(previousPrompt); setSelectedTake(take)
    void enqueue(mode, previousPrompt, nextSeed, `Regeração · Take ${String(take.take).padStart(2, '0')}`)
  }

  return (
    <div className="vidra-shell min-h-screen bg-ink text-paper">
      <div className="ambient-glow ambient-one" />
      <div className="ambient-glow ambient-two" />
      <TopBar aba={aba} onNavigate={setAba} capitulo={capitulo} cena={cena} onCapituloChange={setCapitulo} onCenaChange={setCena} online={online} wsOnline={wsOnline} />

      {(aba === 'i2v' || aba === 'omni') && <main className="shot-layout">
        <LeftToolbar aspectRatio={aspectRatio} onSilent={insertSilentTag} onToggleRatio={() => setAspectRatio((value) => value === '16:9' ? '9:16' : '16:9')} onWorkflow={() => setShowWorkflow(true)} onClear={clearScene} />

        <StagePreview>
          <div className="stage-heading">
            <div><p className="eyebrow">PLANO DE CENA · CAPÍTULO {String(capitulo).padStart(2, '0')}</p><h1>{aba === 'omni' ? 'Referências em movimento' : 'Plano de Cena'}</h1></div>
            <span className={`stage-status ${online ? 'ready' : ''}`}><i />{online ? 'Pronto para criar' : 'ComfyUI desconectado'}</span>
          </div>
          <div className={`preview-stage ${aspectRatio === '9:16' ? 'portrait-stage' : ''}`}>
            <DropSurface className="stage-drop" inputId="stage-frame-picker" accept="image/png,image/jpeg,image/webp" browse={false}
              onFile={(file) => aba === 'omni' ? void uploadOmniReference(file) : void uploadFrame(file, activeFrame === 'last')}
              onReference={toggleRef}>
              {selectedTake ? <video className="stage-video" key={selectedTake.id} src={mediaUrl(selectedTake.output_video_path)} controls playsInline muted={muted} />
                : stageImage ? <img className="stage-image" src={stageImage} alt={aba === 'omni' ? 'Referência visual ativa' : activeFrame === 'last' ? 'Frame final ativo' : 'Frame inicial ativo'} />
                  : <div className="stage-empty"><div className="empty-aperture"><Aperture size={39} strokeWidth={1.2} /></div><b>{aba === 'omni' ? 'Monte o moodboard da cena' : 'Adicione o primeiro frame'}</b><span>{aba === 'omni' ? 'Arraste uma referência visual para cá ou escolha no moodboard.' : 'Arraste uma imagem para o palco ou solte nos cartões de frame abaixo.'}</span><button onClick={() => document.getElementById('stage-frame-picker')?.click()}><ImagePlus size={15} /> Escolher imagem</button></div>}
              {selectedTake && <div className="stage-video-label"><Film size={14} />Cap. {String(selectedTake.capitulo).padStart(2, '0')} · Cena {String(selectedTake.cena).padStart(2, '0')} · Take {String(selectedTake.take).padStart(2, '0')}</div>}
              {!selectedTake && stageImage && <div className="stage-overlay-label"><span>{aba === 'omni' ? 'REFERÊNCIA ATIVA' : activeFrame === 'last' ? 'FRAME FINAL' : 'FRAME INICIAL'}</span><b>{aba === 'omni' ? 'Ref2VA' : 'I2V · 24 FPS'}</b></div>}
            </DropSurface>
            <div className="stage-corner stage-corner-left"><span className="corner-dot" />PRÉ-VISUALIZAÇÃO</div>
            <div className="stage-corner stage-corner-right"><span>{resolucao}</span><span>{aspectRatio}</span></div>
          </div>

          {aba === 'i2v' ? <div className="frame-tray">
            <FrameUpload label="Frame inicial" description="Obrigatório · abre o take" current={firstFrameFile} onChange={(file) => file && void uploadFrame(file)} active={activeFrame === 'first'} onActivate={() => { setActiveFrame('first'); setSelectedTake(null) }} />
            <FrameUpload label="Frame final" description="Opcional · guia o encerramento" current={lastFrameFile} onChange={(file) => file && void uploadFrame(file, true)} active={activeFrame === 'last'} onActivate={() => { setActiveFrame('last'); setSelectedTake(null) }} />
            <div className="frame-tray-note"><span className="sparkle-mini"><Sparkles size={14} /></span><div><b>Continuidade visual</b><span>Use o último frame de um take como abertura do próximo.</span></div></div>
          </div> : <div className="omni-slots-panel">
            <div className="omni-slots-title"><div><span className="eyebrow">MAPA DE REFERÊNCIAS</span><b>Slots Omni <span>{Object.keys(omniUploads).length + chosenRefs.length}/9</span></b></div><span>Solte PNG · JPG · WebP em um slot</span></div>
            <div className="omni-slot-grid">{Array.from({ length: 9 }, (_, index) => {
              const slot = index + 1
              const upload = omniUploads[slot]
              return <DropSurface key={slot} className={`omni-slot ${upload ? 'slot-filled' : ''}`} accept="image/png,image/jpeg,image/webp" onFile={(file) => void uploadOmniReference(file, slot)}>
                {upload ? <><img src={upload.previewUrl} alt={upload.nome} /><span className="slot-label">@image{slot}</span><button className="slot-remove" title={`Remover @image${slot}`} onClick={(event) => { event.stopPropagation(); setOmniUploads((current) => { const next = { ...current }; delete next[slot]; return next }) }}><X size={12} /></button></>
                  : <><Plus size={15} /><span>@image{slot}</span></>}
              </DropSurface>
            })}</div>
          </div>}

          {aba === 'omni' && <div className="audio-summary-strip"><div className="wave-icon"><AudioLines size={16} /></div><div><b>{audioCalc ? 'Áudio pronto para sincronizar' : 'Áudio ainda não adicionado'}</b><span>{audioCalc ? `${formatSeconds(audioCalc.duracao_audio_s)} · ${audioCalc.total_frames} frames estimados` : 'Envie ou gere uma fala no painel Diretor IA.'}</span></div><span className="audio-strip-state">{audioCalc ? 'WAV / MP3' : 'AGUARDANDO'}</span></div>}
        </StagePreview>

        <RightAssistantPanel>
          <section className="assistant-card glass-card">
            <div className="assistant-head"><div className="assistant-orb"><Sparkles size={17} /></div><div><span className="eyebrow">ASSISTENTE DE CENA</span><h2>Diretor IA</h2></div><span className="gemini-tag">GEMINI</span></div>
            <label className="glass-field prompt-field" htmlFor="prompt"><span><Sparkles size={14} /> Prompt visual <small>Direção em inglês · falas PT-BR</small></span><textarea id="prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Descreva a ação, a câmera e o clima. Ex.: A slow dolly-in follows Alana through the rain-soaked station. She turns and whispers: &quot;Eu sabia que você voltaria.&quot;" rows={6} /></label>
            <div className="prompt-meter"><span>{prompt.trim() ? prompt.trim().split(/\s+/).length : 0} palavras · tags e timecodes preservados</span>{promptBeforeOptimization !== null && <button onClick={() => { setPrompt(promptBeforeOptimization); setPromptBeforeOptimization(null) }}>Restaurar original</button>}</div>
            <button className="optimize-action" onClick={() => void optimizePrompt()} disabled={optimizing}>{optimizing ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}Otimizar Prompt com Diretor IA<ChevronRight size={15} /></button>
            <div className="quick-pills"><button onClick={() => setAspectRatio('16:9')}>16:9</button><button onClick={() => setResolucao('720p')}>720p</button><button onClick={() => setDuracao(5)}>5s</button><button onClick={() => setMovimento('baixo')}>Movimento baixo</button></div>

            {aba === 'omni' && <div className="assistant-audio">
              <div className="assistant-section-title"><div><span className="eyebrow">FAIXA DE ÁUDIO</span><b>Voz e lip-sync</b></div>{audioCalc && <span className="duration-chip"><AudioLines size={13} />{formatSeconds(audioCalc.duracao_audio_s)}</span>}</div>
              <DropSurface className="audio-drop" accept=".wav,.mp3,audio/wav,audio/mpeg" onFile={(file) => void uploadAudio(file)}><div className="audio-drop-icon"><Upload size={16} /></div><div><b>{audioPath ? 'Áudio carregado' : 'Solte WAV ou MP3 aqui'}</b><span>{audioPath ? `${formatSeconds(audioCalc?.duracao_audio_s || 0)} · duração calculada` : 'ou clique para procurar no computador'}</span></div><ChevronRight size={15} /></DropSurface>
              <div className="tts-row"><select value={selectedVoiceCharacter} onChange={(event) => setSelectedVoiceCharacter(event.target.value)} aria-label="Voz do personagem"><option value="">Voz do elenco</option>{cast.filter((item) => item.elevenlabs_voice_id).map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select><input value={ttsText} onChange={(event) => setTtsText(event.target.value)} placeholder="Fala em PT-BR…" /><button title="Gerar voz ElevenLabs" onClick={() => void generateAudio()} disabled={audioBusy}>{audioBusy ? <LoaderCircle className="spin" size={15} /> : <Mic2 size={15} />}</button></div>
              {audioCalc && <div className="audio-metrics"><span><small>Respiro</small><b>+{audioCalc.margem_respiro_s.toFixed(1)}s</b></span><span><small>Duração total</small><b>{formatSeconds(audioCalc.segundos_totais)}</b></span><span><small>Frames</small><b>{audioCalc.total_frames}</b></span></div>}
            </div>}

            <div className="generation-controls">
              {aba === 'i2v' && <FieldSelect label="Duração" value={String(duracao)} onChange={(value) => setDuracao(Number(value))} options={['3', '5', '10', '15'].map((value) => [value, `${value} segundos`])} />}
              <FieldSelect label="Resolução" value={resolucao} onChange={setResolucao} options={['480p', '720p', '1080p'].map((value) => [value, value])} />
              <FieldSelect label="Movimento" value={movimento} onChange={setMovimento} options={['fixo/guan', 'baixo', 'medio', 'alto'].map((value) => [value, value === 'medio' ? 'Médio' : value === 'fixo/guan' ? 'Fixo / Guan' : value[0].toUpperCase() + value.slice(1)])} />
            </div>
            <button className="generate-cta" onClick={() => void enqueue(aba === 'omni' ? 'omni' : 'i2v')} disabled={!online || (aba === 'omni' && (!audioPath || !chosenRefs.length && !Object.keys(omniUploads).length))}>
              <span>{pendingCount ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}</span><b>Gerar Take</b><small>{pendingCount ? `${pendingCount} na fila` : 'Enviar para o ComfyUI'}</small><ChevronRight size={17} />
            </button>
            <div className="seed-workflow"><span>Seed <b>{seed}</b></span><button onClick={() => setSeed(Math.floor(Math.random() * 2_000_000_000) + 1)} title="Nova seed"><RefreshCw size={13} /></button><button onClick={() => setShowWorkflow(true)}><Settings2 size={13} /> Workflow</button></div>
          </section>

          <section className="moodboard-card glass-card">
            <div className="assistant-section-title"><div><span className="eyebrow">MOODBOARD / PERSONA</span><b>Elenco & Locações</b></div><button className="moodboard-add" title="Abrir biblioteca" onClick={() => setAba('biblioteca')}><Plus size={17} /></button></div>
            <p className="moodboard-help">Clique para vincular ou arraste um card ao palco. As âncoras mantêm a continuidade visual.</p>
            <ReferencePicker cast={cast} locations={locations} selected={chosenRefs} onToggle={toggleRef} onAllocate={() => void allocate()} allocated={allocatedRefs} includeAnchors={includeAnchors} onAnchors={setIncludeAnchors} />
            <div className="moodboard-footer"><span>{chosenRefs.length + (aba === 'omni' ? Object.keys(omniUploads).length : 0)} referências selecionadas</span><span>máx. 9 · @image1–@image9</span></div>
          </section>
        </RightAssistantPanel>
      </main>}

      {aba === 'diretor' && <main className="secondary-workspace"><div className="workspace-heading glass-heading"><div><p className="eyebrow">ROTEIRO · GEMINI</p><h1>Diretor de Cena</h1></div><span className="gemini-tag">gemini-helium</span></div><section className="director-layout"><div className="panel-surface director-compose"><div className="panel-title-row"><div><span className="eyebrow">DECUPAGEM ASSISTIDA</span><h2>Quebre a cena em takes</h2></div><Sparkles className="director-spark" size={20} /></div><p className="lede">Descreva a intenção dramática. Revise e edite cada plano antes de enviar à fila.</p><textarea className="scene-textarea" value={sceneDescription} onChange={(event) => setSceneDescription(event.target.value)} placeholder="Uma estação vazia ao amanhecer. Alana espera por Samir. Quando ele chega, percebe que está ferido…" rows={8} /><div className="scene-options"><div className="scene-chip"><span>Elenco e locações</span><b>{cast.length} personagens · {locations.length} cenários</b></div><div className="scene-chip"><span>Formato alvo</span><b>{resolucao} · {aspectRatio}</b></div></div><button className="button button-primary" onClick={() => void planScene()} disabled={sceneBusy}>{sceneBusy ? <LoaderCircle className="spin" size={16} /> : <BookOpen size={16} />} Planejar takes com Diretor IA</button><div className="approval-note"><ShieldCheck size={16} /><span>A sugestão não entra na fila automaticamente. Edite e aprove os cartões antes da geração.</span></div></div><div className="scene-results"><div className="section-heading"><div><span className="eyebrow">PRÉ-VISUALIZAÇÃO</span><h3>Decupagem da cena</h3></div>{sceneTakes.length > 0 && <button className="button button-secondary" onClick={() => void sendSceneBatch()}><Send size={14} /> Enviar lote para a fila</button>}</div>{sceneTakes.length ? <div className="take-cards">{sceneTakes.map((take, index) => <SceneCard key={`${take.ordem}-${index}`} take={take} onChange={(updated) => setSceneTakes((items) => items.map((item, i) => i === index ? updated : item))} onEnqueue={() => void enqueue(take.tipo_workflow === 'Omni_Ref2VA_Audio' ? 'omni' : 'i2v', take.prompt_visual, seed + take.ordem, `Take ${take.ordem} · ${take.titulo}`)} />)}</div> : <div className="empty-state"><div className="empty-icon"><Film size={21} /></div><b>A cena ainda está vazia</b><span>Os takes revisáveis aparecem aqui, um a um.</span></div>}</div></section></main>}

      {aba === 'biblioteca' && <CastLibraryView count={cast.length + locations.length} cast={cast} locations={locations} kind={entityKind} setKind={setEntityKind} editing={editing} name={entityName} setName={setEntityName} anchor={anchor} setAnchor={setAnchor} voiceId={voiceId} setVoiceId={setVoiceId} saving={savingEntity} onSave={() => void saveEntity()} onEdit={editEntity} onCancel={() => { setEditing(null); setEntityName(''); setAnchor(''); setVoiceId('') }} onDelete={async (item, kind) => { try { if (kind === 'character') await api.deleteCharacter(item.id); else await api.deleteLocation(item.id); await refreshLibrary(); notify('Registro removido da biblioteca.') } catch (error) { notify(errorMessage(error)) } }} onUploadAngle={uploadCharacterAngle} onUploadPlace={uploadPlacePhoto} />}

      {aba === 'configuracoes' && <SettingsView config={config} geminiKey={geminiKey} elevenKey={elevenKey} onGeminiKeyChange={setGeminiKey} onElevenKeyChange={setElevenKey} online={online} wsOnline={wsOnline} pendingCount={pendingCount} saving={savingConfig} onSave={() => void saveSettings()} />}

      <TimelineBar>
        <div className="timeline-topline"><div className="timeline-title"><div className="timeline-icon"><Activity size={16} /></div><div><b>Timeline & Galeria</b><span>{pendingCount ? `${pendingCount} job(s) na fila` : `${takes.length} takes salvos`}</span></div></div><div className={`timeline-live ${wsOnline ? 'connected' : ''}`}><i />{wsOnline ? 'FILA AO VIVO' : 'WS RECONCONECTANDO'}</div></div>
        {activeTake && <div className="timeline-progress"><div><LoaderCircle className="spin" size={14} /><b>{activeTake.titulo}</b><span>{activeTake.progresso || 8}%</span></div><div className="timeline-progress-track"><i style={{ width: `${activeTake.progresso || 8}%` }} /></div></div>}
        <div className="timeline-track">
          <div className="timeline-ruler">{['0s', '5s', '10s', '15s', '20s', '25s', '30s'].map((tick) => <span key={tick}><i />{tick}</span>)}</div>
          <div className="timeline-takes">{takes.map((take, index) => <TimelineTake key={`${take.id}-${index}`} take={take} selected={selectedTake?.id === take.id} onSelect={() => setSelectedTake(take)} onContinue={() => void continueFrom(take)} onRegenerate={(same) => regenerate(take, same)} />)}
            {!takes.length && <div className="timeline-empty"><Film size={15} /> Seus takes concluídos aparecerão nesta timeline.</div>}
            {jobs.filter((job) => job.status === 'erro').map((job) => <div className="timeline-error" key={job.id}><span>ERRO</span>{job.mensagem || job.titulo}</div>)}
          </div>
        </div>
        <div className="timeline-controls"><div className="timeline-playback"><button title="Anterior" onClick={() => takes[1] && setSelectedTake(takes[1])}><ChevronDown className="rotate-left" size={16} /></button><button title={muted ? 'Ativar som' : 'Silenciar'} onClick={() => setMuted((value) => !value)}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button><button className="timeline-play" title="Selecionar último take" onClick={() => takes[0] && setSelectedTake(takes[0])}><Play size={16} fill="currentColor" /></button><button title="Continuar do último frame" onClick={() => takes[0] && void continueFrom(takes[0])}><ChevronRight size={16} /></button></div><div className="timeline-specs"><span><Move size={13} />{aspectRatio}</span><span><Aperture size={13} />{resolucao}</span><span><Film size={13} />{aba === 'omni' && audioCalc ? formatSeconds(audioCalc.duracao_audio_s) : `${duracao}s`}</span><span><Sparkles size={13} />{movimento === 'medio' ? 'Médio' : movimento}</span></div><div className="timeline-actions">{takes[0] && <button onClick={() => void continueFrom(takes[0])}><RefreshCw size={14} /> Continuar do último frame</button>}{takes[0] && <button onClick={() => regenerate(takes[0], false)}><Sparkles size={14} /> Regerar</button>}<button title="Configurar workflow" onClick={() => setShowWorkflow(true)}><Settings2 size={15} /></button></div></div>
      </TimelineBar>

      {showWorkflow && <WorkflowModal mode={aba === 'omni' ? 'omni' : 'i2v'} config={modeWorkflow} onClose={() => setShowWorkflow(false)} onSave={(value) => { if (aba === 'omni') { setWorkflowOmni(value); localStorage.setItem('novela-workflow-omni', JSON.stringify(value)) } else { setWorkflowI2v(value); localStorage.setItem('novela-workflow-i2v', JSON.stringify(value)) } setShowWorkflow(false); notify('Workflow e mapeamentos salvos neste navegador.') }} />}
      {optimization && <OptimizationModal original={prompt} optimized={optimization.prompt_otimizado} warnings={optimization.avisos} onClose={() => setOptimization(null)} onApply={() => { setPromptBeforeOptimization(prompt); setPrompt(optimization.prompt_otimizado); setOptimization(null); notify('Prompt otimizado aplicado. Você pode restaurar o original no campo de prompt.') }} />}
      {toast && <div className="toast"><span>{toast}</span><button onClick={() => setToast('')} aria-label="Fechar aviso"><X size={15} /></button></div>}
    </div>
  )
}



export default App;
