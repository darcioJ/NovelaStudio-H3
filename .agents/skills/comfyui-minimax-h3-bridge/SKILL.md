---
name: comfyui-minimax-h3-bridge
description: >-
  Use esta skill ao implementar, depurar ou validar a ponte REST/WebSocket entre o backend
  FastAPI e o ComfyUI local (127.0.0.1:8188) para workflows do MiniMax H3 quantizado
  (I2V_FirstFrame, I2V_FirstLastFrame, Omni_Ref2VA_Audio, Text2Video e auxiliar P-H3-Image/FLUX),
  incluindo validação pré-voo de nós, fila sequencial e liberação de VRAM na GPU L4.
---

# Ponte ComfyUI + MiniMax H3

## Objetivo
Garantir comunicação confiável, validada e estritamente sequencial entre o backend FastAPI (`:8190`) e o ComfyUI headless (`127.0.0.1:8188`) dentro do teto de **22,5 GB de VRAM** da NVIDIA L4 (24 GB).

## Endpoints do ComfyUI a Utilizar

| Operação | Método / Rota | Uso |
| :--- | :--- | :--- |
| Saúde e GPU | `GET /system_stats` | Verificar se o engine está pronto e inspecionar VRAM livre/total. |
| Schema de nós | `GET /object_info` | Validar inputs obrigatórios antes de qualquer envio de job. |
| Upload de mídia | `POST /upload/image` | Enviar frames-base, fotos `@image1`..`@image9` e áudios (ou pasta `input/` conforme suporte do nó). |
| Envio de job | `POST /prompt` | Submeter `{ "prompt": workflow, "client_id": client_id }`. |
| Progresso live | `WS /ws?clientId=<id>` | Acompanhar `status`, `executing`, `progress`, `executed` e `execution_error`. |
| Histórico | `GET /history/{prompt_id}` | Obter nomes/subpastas exatos dos arquivos `.mp4`/`.png` gerados. |
| Download | `GET /view?filename=...&subfolder=...&type=output` | Baixar mídia renderizada para persistir no Drive. |
| Interrupção | `POST /interrupt` | Cancelar job em andamento sob comando do usuário. |
| Liberar VRAM | `POST /free` | Enviar `{"unload_models": true, "free_memory": true}` ao trocar de família de modelo. |

## Templates JSON Parametrizados

Manter os workflows em `backend/app/workflows/` com nomes padronizados:
- `I2V_FirstFrame.json` — take guiado por imagem inicial.
- `I2V_FirstLastFrame.json` — take com interpolação entre frame inicial e final.
- `Omni_Ref2VA_Audio.json` — multi-referência (`@image1`..`@image9`, vídeo de referência opcional) + áudio externo para lip-sync.
- `Text2Video.json` — geração direta a partir de prompt.
- `PH3_Image_Flux.json` (opcional) — geração/edição auxiliar de frames estáticos.

### Parâmetros de Injeção Padronizados
Implementar injeção por mapeamento explícito (`node_id` / `input_name` documentado por template), nunca por substituição textual frágil em JSON bruto:
- **Prompt** (texto validado; sem reescrita silenciosa).
- **Imagens de referência:** `first_frame`, `last_frame` e slots `@image1`..`@image9`.
- **Áudio externo:** `.wav`/`.mp3` (quando modo Omni/lip-sync).
- **Seed:** inteiro positivo (salvar sempre a seed efetiva para permitir "Regerar com mesma Seed").
- **Resolução e Aspect Ratio:** `480p`, `720p` (padrão), `1080p` em `16:9` ou `9:16`. Garantir dimensões múltiplas compatíveis com o VAE/modelo (ex.: múltiplos de 16 ou 32 conforme template).
- **Intensidade de movimento:** mapear `fixo/guan`, `baixo`, `medio`, `alto` para parâmetros numéricos explícitos no template (ex.: força de movimento/guia).
- **Contagem de frames:** valor já calculado pelo pipeline de áudio (`fps * segundos + 1`).

## Procedimento de Validação Pré-Voo (Obrigatório)

1. Buscar e fazer cache temporário de `GET /object_info` (invalidável ao reiniciar ComfyUI).
2. Para cada nó no workflow preenchido:
   - Confirmar que `class_type` existe em `object_info`.
   - Verificar todos os campos listados em `input.required`.
   - Caso algum campo obrigatório falte ou seja `None`, **abortar antes de chamar `POST /prompt`** e retornar erro claro em PT-BR indicando `node_id`, `class_type` e os inputs ausentes.
   - Checar explicitamente nós críticos conhecidos do MiniMax H3, como `MiniMaxH3MotionContext` (exige `geiru_drop`, `hold` e `sound_release`), falhando de forma explicativa caso o custom node mude assinatura.
3. Bloquear qualquer workflow que contenha custom nodes de concatenação de vídeo; a união de takes pertence ao `ffmpeg` no backend.

## Fila Sequencial e Proteção de VRAM

1. Usar `asyncio.Lock` + fila FIFO persistida para garantir **exatamente 1 job ativo por vez**.
2. Manter apenas um conjunto de pesos quantizados carregado por perfil:
   - **Perfil Vídeo (MiniMax H3):** Diffusion `int8`/`fp8` Turbo 6–8 steps + `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` + `minimax_h3_video_vae_int8_convrot.safetensors` + `minimax_h3_audio_vae_fp32.safetensors`.
   - **Perfil Imagem (`P-H3-Image`/FLUX):** só carregar após `POST /free` bem-sucedido e confirmação de encerramento do job de vídeo.
3. Tratar `execution_error`, timeout de WebSocket (com reconexão controlada) e erro de OOM (`CUDA out of memory`): marcar o job como `erro`, sugerir redução de resolução/duração em PT-BR e executar `POST /free` antes do próximo item da fila.

## Checklist de Verificação
- [ ] Testes `pytest` com mock de `/object_info` validando detecção de `required_input_missing` (incluindo cenário `MiniMaxH3MotionContext` sem `geiru_drop`/`hold`/`sound_release`).
- [ ] Teste simulando eventos WebSocket (`progress` → `executed` → `/history` → `/view`) atualizando o status do job.
- [ ] Teste comprovando que 3 jobs enfileirados em paralelo são despachados estritamente 1 por vez.
- [ ] Teste verificando chamada a `POST /free` ao alternar de workflow de vídeo para `PH3_Image_Flux`.
- [ ] Validação sintática de todos os arquivos JSON em `backend/app/workflows/`.
