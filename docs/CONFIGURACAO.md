# Configuração e persistência

## Variáveis de ambiente

| Variável | Padrão | Uso |
| --- | --- | --- |
| `NOVELA_STORAGE_ROOT` | Drive montado: `/content/drive/MyDrive/NovelaStudio`; sem Drive: `./data` | Pasta de mídia, biblioteca, configurações e cópia do banco |
| `COMFYUI_URL` | `http://127.0.0.1:8188` | API HTTP do ComfyUI |
| `COMFYUI_WS_URL` | `ws://127.0.0.1:8188` | WebSocket do ComfyUI |
| `COMFYUI_INPUT_DIR` | `/content/ComfyUI/input` | Diretório de entrada para áudios enviados ao ComfyUI |
| `COMFYUI_TIMEOUT_S` | `30` | Timeout de chamadas REST do ComfyUI |
| `COMFYUI_JOB_TIMEOUT_S` | `3600` | Timeout máximo por job |
| `NOVELA_FPS` | `24` | FPS padrão |
| `NOVELA_BREATHING_ROOM_S` | `1.5` | Margem padrão somada à duração do áudio |
| `NOVELA_MAX_FRAMES` | `243` | Teto de frames alinhado ao grid `17k + 5` (cobre 10s @ 24fps) |
| `NOVELA_DB_LOCAL_PATH` | `/tmp/novelastudio.db` | SQLite local para evitar locks no FUSE do Google Drive |
| `GEMINI_MODEL` | `gemini-helium` | Modelo Gemini usado pelo Diretor IA |
| `GEMINI_API_KEY` | — | Chave Gemini |
| `ELEVENLABS_API_KEY` | — | Chave ElevenLabs |
| `WAN3_API_KEY` / `WAN3_API_URL` | — | Chave e endpoint opcional de fallback Wan 3.0 |
| `KLING_API_KEY` / `KLING_API_URL` | — | Chave e endpoint opcional de fallback Kling |

## Chaves de API

As chaves salvas pela aba **Configurações** são gravadas em `Config/secrets.json` (com permissão `0600`) usando nomes canônicos em maiúsculas (`GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `WAN3_API_KEY`, `KLING_API_KEY`). As respostas de `GET /api/config` sempre retornam apenas o status booleano e a máscara dos últimos 4 caracteres.

Variáveis de ambiente têm precedência sobre `secrets.json`.
