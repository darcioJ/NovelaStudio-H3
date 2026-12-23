# API do NovelaStudio H3

O FastAPI publica o schema interativo em `/docs` e `/openapi.json`. Todas as rotas HTTP são relativas ao host que serve a aplicação. A fila transmite eventos em `/ws/queue`.

## Saúde, ComfyUI e workflows

| Método e rota | Descrição |
| --- | --- |
| `GET /api/health` | Estado do backend, ComfyUI e raiz de armazenamento |
| `GET /api/comfyui/object-info?refresh=false` | Consulta `/object_info` do ComfyUI para validar nós e entradas |
| `GET /api/workflows/i2v` | Template I2V padrão e seus bindings |
| `GET /api/workflows/omni` | Template Omni `Ref2VA` padrão e seus bindings |
| `POST /api/generate` | Executa um take com o workflow e bindings informados |
| `WS /ws/queue` | Eventos de conexão, progresso, conclusão e erro da geração |

`POST /api/generate` recebe `modo` (`i2v` ou `omni`), `workflow`, `bindings` e metadados de capítulo/cena/take. No Omni, também recebe `audio_path`; o backend mede a duração, soma a margem e define `total_frames` antes de validar e enviar o workflow ao ComfyUI.

## Mídia e continuidade

| Método e rota | Descrição |
| --- | --- |
| `POST /api/media/upload` | Upload de imagem, WAV/MP3 ou MP4/MOV |
| `POST /api/audio/frames` | Calcula duração, segundos totais e frames de um áudio salvo |
| `POST /api/continuity/last-frame` | Extrai o último frame com FFmpeg e envia a imagem ao ComfyUI |
| `GET /api/files/{relative_path}` | Serve arquivos dentro da raiz de armazenamento |

O cálculo parte de `round(fps * (duração + margem)) + 1` e arredonda para cima até o grid MiniMax H3 `17k + 5` (por exemplo, 121 passa a 124). `NOVELA_MAX_FRAMES` limita a contagem calculada antes desse alinhamento. Caminhos enviados ao backend precisam apontar para arquivos dentro de `NOVELA_STORAGE_ROOT`.

## Biblioteca e galeria

| Método e rota | Descrição |
| --- | --- |
| `GET /api/cast` | Lista personagens |
| `POST /api/cast` | Cria personagem |
| `PUT /api/cast/{character_id}` | Atualiza personagem |
| `DELETE /api/cast/{character_id}` | Remove personagem e referências |
| `PUT /api/cast/{character_id}/photos/{angle}` | Envia foto `close`, `frente`, `perfil` ou `costas` |
| `DELETE /api/cast/{character_id}/photos/{angle}` | Remove uma foto do personagem |
| `GET /api/locations` | Lista locações |
| `POST /api/locations` | Cria locação |
| `PUT /api/locations/{location_id}` | Atualiza locação |
| `DELETE /api/locations/{location_id}` | Remove locação |
| `POST /api/locations/{location_id}/photos` | Adiciona foto de locação |
| `DELETE /api/locations/{location_id}/photos/{index}` | Remove foto da locação |
| `POST /api/references/allocate` | Aloca até nove referências como `@image1` a `@image9` |
| `GET /api/takes` | Lista takes salvos |

Os campos de entrada e as respostas de cada operação estão descritos pelo schema OpenAPI em `/docs`.

## Diretor IA, voz e configuração

| Método e rota | Descrição |
| --- | --- |
| `GET /api/config` | Retorna modelo Gemini e estado mascarado das chaves |
| `PUT /api/config` | Salva ou remove chaves Gemini e ElevenLabs |
| `POST /api/director/optimize-prompt` | Sugere prompt sem substituir silenciosamente o original |
| `POST /api/director/break-scene` | Divide descrição em takes revisáveis; não enfileira geração |
| `POST /api/elevenlabs/audio` | Gera áudio TTS ou transforma áudio com STS |

## Exemplo de verificação

```bash
curl http://127.0.0.1:8190/api/health
curl http://127.0.0.1:8190/api/workflows/i2v
```

As respostas de erro usam códigos HTTP e mensagens em português. Não inclua chaves de API em URL, logs ou exemplos de requisição.
