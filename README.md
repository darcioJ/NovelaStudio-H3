# NovelaStudio H3

Estúdio web em **Português (PT-BR)** para planejar e produzir takes de novela com **MiniMax H3** no ComfyUI (GPU NVIDIA L4 — 24 GB VRAM), combinando frontend React, backend FastAPI e persistência local ou no Google Drive.

## Recursos

- **I2V** (Primeiro Frame / Frame Inicial e Final) e **Modo Omni `Ref2VA`** com `@image1`–`@image9` e sincronia labial por áudio.
- **Modo Diretor IA** (Gemini `gemini-helium`) com otimização não-destrutiva de prompts (botão explícito + diff) e decupagem em takes revisáveis/reordenáveis.
- **Imagem sem Censura (Opcional)** (`P-H3-Image` / FLUX) com liberação automática de VRAM (`POST /free`) ao alternar perfis.
- **Biblioteca de Elenco & Locações** persistente com 4 ângulos por personagem (`close`, `frente`, `perfil`, `costas`), fotos amplas de cenários e exclusão individual.
- **Biblioteca de Ativos** persistente para imagens, áudios WAV/MP3 e vídeos MP4/MOV; uploads diretos, áudio ElevenLabs e frames gerados também entram no catálogo em `NOVELA_STORAGE_ROOT`.
- **Fila assíncrona sequencial** persistida em SQLite (`GET/POST /api/queue`, cancelamento/interrupção) com progresso em tempo real via WebSocket (`/ws/queue`).
- **Pipeline de áudio e FFmpeg**: leitura de duração `.wav`/`.mp3`, margem de respiro configurável, alinhamento ao grid MiniMax H3 (`17k + 5`), concatenação normalizada por cena (`POST /api/scenes/{cap}/{cena}/concat`), download `.mp4` e exportação `.zip`.
- **ElevenLabs TTS/STS** e **fallbacks modulares em nuvem** (**Wan 3.0** / **Kling**).
- Templates prontos em `workflows/`: `minimax_h3_i2v_api.json`, `minimax_h3_omni_ref2va_api.json`, `minimax_h3_t2v_api.json` e `ph3_image_flux_api.json`.

## Requisitos

- Python 3.11+
- Node.js 20+ e npm
- FFmpeg (`ffmpeg` e `ffprobe`) no `PATH`
- ComfyUI em `http://127.0.0.1:8188`

## Executar localmente

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn main:app --host 127.0.0.1 --port 8190
```

Em outro terminal:

```bash
cd frontend
npm ci
npm run dev
```

Abra `http://127.0.0.1:5173` (o Vite encaminha `/api` e `/ws` ao FastAPI na porta `8190`). Para servir o build pelo próprio FastAPI, execute `npm run build` em `frontend/` e acesse `http://127.0.0.1:8190`.

## Google Colab Pro (L4)

Abra [`notebook/NovelaStudio_Colab.ipynb`](notebook/NovelaStudio_Colab.ipynb) e execute as células em ordem. Consulte [`docs/COLAB.md`](docs/COLAB.md) e [`docs/CONFIGURACAO.md`](docs/CONFIGURACAO.md).

## Verificações e Testes

```bash
# Backend
cd backend && .venv/bin/pytest -v

# Frontend
cd ../frontend && npx tsc --noEmit && npm run build
```

## Estrutura

```text
backend/       API FastAPI, worker de fila, ponte ComfyUI, áudio/ffmpeg e testes pytest
frontend/      Estúdio web React + TypeScript + Tailwind + Vite (100% PT-BR)
notebook/      Launcher para Google Colab Pro (L4)
workflows/     Templates JSON no formato API do ComfyUI
docs/          Guias de API, configuração e operação no Colab
.agents/       Skills especializadas descobertas pelo Antigravity
```
