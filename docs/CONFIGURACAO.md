# Configuração e persistência

## Variáveis de ambiente

| Variável | Padrão | Uso |
| --- | --- | --- |
| `NOVELA_STORAGE_ROOT` | Drive montado: `/content/drive/MyDrive/NovelaStudio`; sem Drive: `./data` | Pasta de mídia, biblioteca, configurações e cópias do banco |
| `COMFYUI_URL` | `http://127.0.0.1:8188` | API HTTP do ComfyUI |
| `COMFYUI_WS_URL` | `ws://127.0.0.1:8188` | WebSocket do ComfyUI |
| `COMFYUI_INPUT_DIR` | `/content/ComfyUI/input` | Diretório compartilhado para áudio enviado ao ComfyUI |
| `COMFYUI_TIMEOUT_S` | `30` | Timeout de chamadas do cliente ComfyUI |
| `COMFYUI_JOB_TIMEOUT_S` | `3600` | Timeout máximo de um job de geração |
| `NOVELA_FPS` | `24` | FPS usado na estimativa de frames |
| `NOVELA_BREATHING_ROOM_S` | `1.5` | Margem somada à duração do áudio |
| `NOVELA_MAX_FRAMES` | `241` | Teto de frames aplicado pelo backend |
| `NOVELA_DB_LOCAL_PATH` | `/tmp/novelastudio.db` | Banco SQLite local usado para reduzir locks no Drive |
| `GEMINI_MODEL` | `gemini-helium` | Modelo do Gemini usado pelo Diretor IA |
| `GEMINI_API_KEY` | — | Chave do Gemini; alternativa à chave salva pela interface |
| `ELEVENLABS_API_KEY` | — | Chave ElevenLabs; alternativa à chave salva pela interface |

No desenvolvimento local, uma configuração comum é:

```bash
export NOVELA_STORAGE_ROOT="$PWD/data"
export COMFYUI_URL="http://127.0.0.1:8188"
export COMFYUI_WS_URL="ws://127.0.0.1:8188"
export COMFYUI_INPUT_DIR="/caminho/para/ComfyUI/input"
```

## Chaves de API

As chaves podem ser salvas na aba **Configurações**. O backend grava os valores em `Config/secrets.json` dentro de `NOVELA_STORAGE_ROOT`, aplica permissão `0600` quando o sistema suporta esse modo e retorna à interface somente o estado configurado e os últimos quatro caracteres mascarados.

Variáveis de ambiente têm precedência sobre as chaves salvas. Não envie `secrets.json`, arquivos `.env` nem credenciais para o Git. O `.gitignore` da raiz exclui `.env*`, `data/` e o banco local do projeto.

## Persistência sem locks do Google Drive

O SQLite é aberto em `NOVELA_DB_LOCAL_PATH` (padrão `/tmp/novelastudio.db`). O backend mantém operações SQLite no disco local e replica o banco para `NOVELA_STORAGE_ROOT/DB/novelastudio.db` usando a API de backup SQLite e substituição atômica. Isso evita manter o banco aberto diretamente no Drive montado.

Fotos, áudios, vídeos e sidecars JSON são gravados diretamente no armazenamento configurado. O backend escreve arquivos temporários e os renomeia ao concluir para reduzir o risco de arquivo parcial.

## Organização padrão

```text
NovelaStudio/
├── Áudios/
├── Capítulos/Cap_01/Cena_01/Take_01.mp4
├── Capítulos/Cap_01/Cena_01/Take_01.json
├── Config/secrets.json
├── DB/novelastudio.db
├── Elenco/<personagem>/close|frente|perfil|costas.<ext>
└── Locações/<locação>/ref_01.<ext>
```

Cada take recebe um JSON sidecar com prompts, seed, configuração visual e referências. O banco local pode ser reconstruído a partir da cópia do Drive na inicialização quando o arquivo local ainda não existe.
