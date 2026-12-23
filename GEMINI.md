# GEMINI.md — Regras do Projeto NovelaStudio H3

## 1. Visão Geral

**NovelaStudio H3** é uma aplicação web **100% em Português (PT-BR)** para produção audiovisual de novelas com IA, projetada para rodar no **Google Colab Pro (GPU NVIDIA L4 — 24 GB VRAM)**. Atua como estúdio visual personalizado sobre a API REST/WebSocket do **ComfyUI (`127.0.0.1:8188`)** com **MiniMax H3** quantizado e integrações opcionais via API externa (**Gemini API `gemini-helium`**, **ElevenLabs STS/TTS** e fallbacks modulares **Wan 3.0 / Kling**).

---

## 2. Arquitetura em 3 Camadas e Convenção de Pastas

- `notebook/NovelaStudio_Colab.ipynb` — **Camada A (Launcher Colab):** notebook enxuto de 3 a 4 células. Monta o Drive, prepara o ComfyUI + pesos quantizados em disco local efêmero, inicia ComfyUI headless (`127.0.0.1:8188`) e o servidor web (`8190`), expõe via `google.colab.kernel.proxyPort(8190)`, inclui script anti-idle e aviso explícito de encerramento seguro (`Disconnect and delete runtime`).
- `backend/` — **Camada B (Orquestrador Python / FastAPI na porta `8190`):** ponte REST/WebSocket com o ComfyUI, validador pré-voo de nós, cálculo automático de duração por áudio, fila assíncrona estritamente sequencial, concatenação e empacotamento via `ffmpeg`, persistência de elenco/locações/takes/fila no Drive e adaptadores de APIs externas.
- `frontend/` — **Camada C (Estúdio Web React + TypeScript + Tailwind CSS + Vite):** interface 100% PT-BR servida pelo FastAPI na porta `8190`. Módulos obrigatórios:
  1. **I2V** (Primeiro Frame / Frame Inicial e Final);
  2. **Modo Omni (`Ref2VA` + Lip-Sync)** (`@image1`..`@image9`, vídeo de referência e áudio externo);
  3. **Modo Diretor / Roteiro de Cena** (Agente Gemini `gemini-helium`);
  4. **Imagem sem Censura (Opcional)** (`P-H3-Image` / FLUX);
  5. **Biblioteca de Elenco & Locações** (CRUD persistente);
  6. **Painel de Fila & Galeria** (progresso em tempo real, player, seed, concatenação `ffmpeg`, download `.mp4` e `.zip`).
- `workflows/` — templates JSON validados no formato API do ComfyUI (`minimax_h3_i2v_api.json`, `minimax_h3_omni_ref2va_api.json`, `minimax_h3_t2v_api.json`, `ph3_image_flux_api.json`).
- `.agents/skills/` — skills especializadas sob demanda, descobertas nativamente pelo Antigravity.

---

## 3. Regras Técnicas Inegociáveis

### 3.1 Teto de VRAM (22,5 GB na NVIDIA L4 — 24 GB)
- A fila do backend DEVE executar **estritamente 1 job por vez** no ComfyUI (nunca disparar gerações concorrentes).
- Usar exclusivamente os pesos quantizados definidos para caber na L4:
  - **Diffusion Model:** `int8` / `fp8` com aceleração Turbo 4–8 steps (ex.: `Comfy-Org/MiniMax-H3` `fl2va`/`ref2va` `int8` ou `Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8`).
  - **Text Encoder:** `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`.
  - **Video VAE:** `minimax_h3_video_vae_int8_convrot.safetensors`.
  - **Audio VAE:** `minimax_h3_audio_vae_fp32.safetensors`.
- Nunca carregar modelos extras simultaneamente na VRAM. Ao alternar entre perfis (`i2v`, `omni`, `t2v`, `image`) ou após OOM, chamar `POST /free` no ComfyUI (`unload_models: true, free_memory: true`).

### 3.2 Compatibilidade de Nós ComfyUI e Concatenação via `ffmpeg`
- Antes de todo `POST /prompt`, validar o workflow JSON preenchido contra `GET /object_info` do ComfyUI para impedir erros `required_input_missing` (especialmente em nós sensíveis como `MiniMaxH3MotionContext`, que exige `geiru_drop`, `hold` e `sound_release`).
- Toda concatenação/junção de takes e cenas DEVE ser executada via **`ffmpeg` no backend Python**, nunca por custom nodes instáveis do ComfyUI.
- Workflows suportados em `workflows/`: `minimax_h3_i2v_api.json`, `minimax_h3_omni_ref2va_api.json`, `minimax_h3_t2v_api.json` e `ph3_image_flux_api.json`.

### 3.3 Cálculo Determinístico de Duração por Áudio
- Ao anexar áudio de fala (`.wav`/`.mp3`), ler a duração exata via `ffprobe` (com fallback `mutagen`).
- Somar margem configurável de respiro dramático (padrão `+1.5s` a `+2.0s`).
- Converter para frames usando `frames_brutos = round(fps * segundos_totais) + 1`, alinhando para cima ao grid do MiniMax H3 (`17k + 5`, respeitando o teto seguro de VRAM `NOVELA_MAX_FRAMES`).

### 3.4 Sem Reescrita Destrutiva de Prompts
- O refinamento via Gemini (`gemini-helium`) **só pode ser disparado** por ação explícita do usuário no botão **"Otimizar Prompt com Diretor IA"**.
- Jamais sobrescrever silenciosamente:
  - timecodes;
  - tags de controle como `[SILENT FOOTAGE, NO DIALOGUE, LIPS REMAIN CLOSED]`;
  - referências de imagem `@image1`..`@image9`;
  - falas em PT-BR entre aspas (`"..."`).
- Preservar sempre o prompt original para permitir comparação/reversão em 1 clique.

### 3.5 Idioma, Proxy do Colab e Persistência no Google Drive
- **Idioma:** UI, mensagens de erro, logs voltados ao usuário, documentação e regras **100% em PT-BR**. Prompts enviados ao MiniMax H3 devem ser enxutos (**35–70 palavras**), com direção visual em inglês e falas em PT-BR entre aspas.
- **Compatibilidade com Proxy Colab:** O frontend deve usar `base: './'`, requisições relativas (`./api/...`) e URL WebSocket derivada de `window.location`, nunca `localhost:8190` ou `8188` hardcoded, para operar corretamente sob `google.colab.kernel.proxyPort(8190)`.
- **Persistência:** Base configurável por `NOVELA_STORAGE_ROOT` (padrão `/content/drive/MyDrive/NovelaStudio`). Outputs organizados em `Capítulos/Cap_XX/Cena_YY/Take_ZZ.mp4`.

### 3.6 Segurança de Credenciais
- Chaves de API (Gemini, ElevenLabs, Wan 3.0, Kling) são fornecidas pelo usuário via UI/Configurações ou variáveis de ambiente.
- Nunca hardcodar chaves, nunca commitá-las no repositório, nunca registrá-las em logs e sempre mascará-las nas respostas REST.

---

## 4. Padrões de Engenharia e Verificação

- **Backend (Python 3.11+ / FastAPI):** endpoints `async`, schemas Pydantic v2, timeouts explícitos em chamadas externas, testes automatizados com `pytest` (mocks para ComfyUI, Gemini, ElevenLabs e fallbacks).
- **Frontend (React + TypeScript strict + Tailwind + Vite):** tipagem estrita sem `any` desnecessário, validar com `npx tsc --noEmit` e `npm run build`.
- **Templates JSON e Notebook:** validar sintaxe JSON e schemas (`nbformat: 4`, sem outputs residuais nem segredos no `.ipynb`).
- **Parâmetros padrão de geração:** resolução `720p` (opções `480p`, `1080p`), aspect ratio `16:9` ou `9:16`, movimento `fixo/guan`, `baixo`, `medio`, `alto`.

---

## 5. Fases de Implementação

1. **Fase 1:** Estrutura (`notebook/`, `backend/`, `frontend/`, `workflows/`) + cliente REST/WebSocket funcional do ComfyUI com suporte a **I2V**, **Omni (`Ref2VA` + Áudio)**, **T2V** e **Imagem auxiliar**.
2. **Fase 2:** **Biblioteca de Elenco e Locações** persistente no Google Drive + leitor automático de duração de áudio `.wav`/`.mp3`.
3. **Fase 3:** **Agente Diretor (`gemini-helium`)**, integração opcional **ElevenLabs (TTS/STS)**, fila assíncrona persistida, fallbacks modulares (**Wan 3.0 / Kling**) e concatenação via **`ffmpeg`** por cena/capítulo + exportação `.zip`.
4. **Fase 4:** Empacotamento do launcher **`notebook/NovelaStudio_Colab.ipynb`** (3 a 4 células) pronto para Google Colab Pro (L4).

---

## 6. Skills do Projeto (`.agents/skills/`)

Ativar a skill correspondente **antes** de implementar ou alterar cada domínio:

| Skill | Quando ativar |
| :--- | :--- |
| `comfyui-minimax-h3-bridge` | Ponte REST/WS ComfyUI, templates JSON, validador `/object_info`, fila sequencial e gestão de VRAM (`/free`). |
| `audio-ffmpeg-pipeline` | Leitura de duração `.wav`/`.mp3`, cálculo de frames, concatenação `ffmpeg`, estrutura `Cap_XX/Cena_YY/Take_ZZ.mp4` e `.zip`. |
| `novela-director-ai-integrations` | Gemini `gemini-helium` (Diretor/Otimizador não-destrutivo), ElevenLabs STS/TTS, adaptadores Wan 3.0/Kling e chaves seguras. |
| `cast-locations-persistence` | CRUD de Personagens/Locações, persistência segura no Drive/SQLite, `@image1`..`@image9` automático, histórico e seed. |
| `studio-frontend-ptbr` | Interface React/TS/Tailwind 100% PT-BR, abas do estúdio, proxy relativo do Colab e UX da fila/galeria. |
| `colab-l4-launcher` | Criação ou manutenção do `notebook/NovelaStudio_Colab.ipynb`, downloads Hugging Face, proxy e anti-idle. |
