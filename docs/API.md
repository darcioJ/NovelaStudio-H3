# API do NovelaStudio H3

O FastAPI publica o schema interativo em `/docs` e `/openapi.json`. Todas as rotas são relativas ao host que serve a aplicação; a fila transmite eventos ao vivo em `/ws/queue`.

## Saúde, ComfyUI e workflows

| Método e rota | Descrição |
| --- | --- |
| `GET /api/health` | Estado do backend, ComfyUI, armazenamento e `system_stats` (VRAM) |
| `GET /api/comfyui/object-info?refresh=false` | Consulta `/object_info` do ComfyUI |
| `POST /api/comfyui/free` | Libera VRAM no ComfyUI (`unload_models: true, free_memory: true`) |
| `GET /api/workflows/{modo}` | Templates `i2v`, `omni`, `t2v` ou `image` com bindings padrão |

## Fila assíncrona e geração

| Método e rota | Descrição |
| --- | --- |
| `GET /api/queue` | Lista jobs persistidos da fila (pendente, executando, concluído, erro, cancelado) |
| `POST /api/queue` | Enfileira take/frame de forma assíncrona (`202 Accepted`) para execução sequencial (1 por vez). No Omni, áudio (`audio_path`) e referências (`@image1`..`@image9`) são opcionais; aceita `duracao_s` e `usar_duracao_audio` |
| `POST /api/queue/batch` | Enfileira de 1 a 4 variações sequenciais (`variacoes`) com seeds distintas (`202 Accepted`) |
| `POST /api/queue/{job_id}/retry` | Re-enfileira job com erro ou cancelado (`202 Accepted`) |
| `POST /api/queue/{job_id}/prioritize` | Coloca job pendente no topo da fila |
| `DELETE /api/queue/finished` | Remove jobs concluídos, com erro ou cancelados |
| `POST /api/queue/{job_id}/cancel` | Cancela job pendente ou interrompe o job ativo no ComfyUI |
| `POST /api/generate` | Execução síncrona (compatibilidade) |
| `WS /ws/queue` | Eventos ao vivo (`conexao`, `job`, `progresso`) |

## Mídia, áudio, cenas e continuidade

| Método e rota | Descrição |
| --- | --- |
| `POST /api/media/upload` | Upload de imagem, áudio WAV/MP3 ou vídeo MP4/MOV |
| `POST /api/audio/frames` | Calcula duração, respiro dramático, `frames_brutos` e `total_frames` alinhado ao grid `17k + 5` |
| `POST /api/continuity/last-frame` | Extrai o último frame (ou um `timestamp_s` exato) via FFmpeg e envia ao ComfyUI |
| `POST /api/scenes/{capitulo}/{cena}/concat` | Concatena todos os takes (ou `somente_aprovados`) da cena via FFmpeg normalizado (`yuv420p`, AAC 48 kHz) |
| `POST /api/chapters/{capitulo}/concat` | Concatena todos os takes (ou `somente_aprovados`) de todas as cenas do capítulo em `Cap_XX_Completo.mp4` |
| `GET /api/scenes/{capitulo}/{cena}/zip` | Exporta pacote `.zip` com takes e sidecars `.json` da cena |
| `PATCH /api/takes/{take_id}` | Marca/desmarca take como aprovado (`★`) e edita nota de direção |
| `DELETE /api/takes/{take_id}` | Remove take ruim (`.mp4`, sidecar `.json` e registro SQLite) |
| `GET /api/takes/{take_id}/download` | Download direto do `.mp4` do take |
| `GET /api/files/{relative_path}` | Serve arquivo dentro de `NOVELA_STORAGE_ROOT` |

## Biblioteca de Elenco e Locações

| Método e rota | Descrição |
| --- | --- |
| `GET/POST /api/cast` | Lista / cria personagem |
| `PUT/DELETE /api/cast/{character_id}` | Atualiza / remove personagem |
| `PUT/DELETE /api/cast/{character_id}/photos/{angle}` | Envia / remove foto (`close`, `frente`, `perfil`, `costas`) |
| `GET/POST /api/locations` | Lista / cria locação |
| `PUT/DELETE /api/locations/{location_id}` | Atualiza / remove locação |
| `POST /api/locations/{location_id}/photos` | Adiciona foto ampla |
| `DELETE /api/locations/{location_id}/photos/{index}` | Remove foto da locação |
| `POST /api/references/allocate` | Aloca até 9 referências em `@image1`..`@image9` |
| `GET /api/takes` | Lista takes salvos |

## Diretor IA, voz e configurações

| Método e rota | Descrição |
| --- | --- |
| `GET /api/config` | Estado mascarado de Gemini, ElevenLabs, Wan 3.0, Kling, modelo e padrões de FPS/respiro |
| `PUT /api/config` | Atualiza chaves (salvas em maiúsculas em `Config/secrets.json`) e padrões |
| `POST /api/director/optimize-prompt` | Otimização explícita e não-destrutiva de prompt (retorna diff e avisos) |
| `POST /api/director/break-scene` | Quebra cena em takes revisáveis (não enfileira automaticamente) |
| `POST /api/elevenlabs/audio` | Gera/converte voz ElevenLabs (`tts` ou `sts`) e devolve duração + frames |
