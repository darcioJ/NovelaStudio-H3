---
name: colab-l4-launcher
description: >-
  Use esta skill ao criar, editar ou validar o notebook launcher notebook/NovelaStudio_Colab.ipynb
  para execução no Google Colab Pro (GPU NVIDIA L4 - 24GB), incluindo montagem do Google Drive,
  instalação do ComfyUI e download rápido de pesos quantizados do MiniMax H3, subida dos serviços
  em background, proxy nativo (proxyPort 8190), script anti-idle e aviso de encerramento seguro.
---

# Notebook Launcher Google Colab Pro (L4 — 24 GB)

## Objetivo
Manter `notebook/NovelaStudio_Colab.ipynb` enxuto (**3 a 4 células**), previsível e rápido para subir todo o NovelaStudio H3 no Google Colab Pro com GPU NVIDIA L4.

## Estrutura Obrigatória das Células

### Célula 1 — Setup, GPU Check & Montagem do Google Drive
- Verificar `nvidia-smi` e validar se a GPU é **NVIDIA L4** (~24 GB VRAM); se não for, exibir aviso claro em PT-BR sobre risco de OOM.
- Montar o Google Drive em `/content/drive` e definir `NOVELA_STORAGE_ROOT=/content/drive/MyDrive/NovelaStudio`.
- Criar diretórios persistentes se não existirem: `Capítulos/`, `Elenco/`, `Locações/`, `Áudios/`, `DB/`, `Config/`.
- Clonar ou atualizar o repositório do NovelaStudio H3 em `/content/NovelaStudio`.
- Instalar dependências Python do backend (`requirements.txt`), garantir `ffmpeg`/`ffprobe` instalado e compilar o frontend (`npm ci && npm run build`) ou usar build empacotado.

### Célula 2 — Engine (ComfyUI + Pesos Quantizados)
- Clonar o **ComfyUI** em `/content/ComfyUI` (disco local efêmero de alta velocidade, **não** dentro do Drive para evitar lentidão e esgotar cota).
- Instalar dependências PyTorch / CUDA 13 compatíveis com o ambiente e os custom nodes necessários para MiniMax H3 (verificar versões fixadas/compatíveis para evitar quebra de inputs como `MiniMaxH3MotionContext`).
- Ativar `hf_transfer` (`HF_HUB_ENABLE_HF_TRANSFER=1`) para downloads rápidos (~1–2 min) diretamente para `/content/ComfyUI/models/`:
  - **Diffusion Model (`int8` / `fp8` Turbo 6–8 steps):** ex. `Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8` ou `Comfy-Org/MiniMax-H3` `Ref2VA` → `models/diffusion_models/`.
  - **Text Encoder:** `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` → `models/text_encoders/`.
  - **Video VAE:** `minimax_h3_video_vae_int8_convrot.safetensors` → `models/vae/`.
  - **Audio VAE:** `minimax_h3_audio_vae_fp32.safetensors` → `models/vae/`.
- Pular download de arquivos que já existam e tenham tamanho válido (idempotência ao re-executar a célula).
- Manter pesos auxiliares (`P-H3-Image`/FLUX) em opção explícita desmarcada por padrão (`BAIXAR_MODELO_IMAGEM = False`) para economizar tempo e disco.

### Célula 3 — Serviços em Background & Proxy Nativo
- Iniciar o ComfyUI headless em `127.0.0.1:8188` redirecionando logs para `/tmp/comfyui.log` (ex.: `--listen 127.0.0.1 --port 8188 --lowvram` apenas se necessário; evitar flags que prejudiquem performance na L4 quando os pesos já são quantizados).
- Aguardar healthcheck ativo em `http://127.0.0.1:8188/system_stats` (com timeout e impressão das últimas linhas de `/tmp/comfyui.log` caso falhe).
- Iniciar o backend FastAPI (servindo também o frontend compilado) na porta `8190` (`uvicorn ... --host 127.0.0.1 --port 8190`), redirecionando logs para `/tmp/novelastudio.log`, aguardando healthcheck local.
- Expor a interface via proxy nativo do Colab:
  ```python
  from google.colab.kernel import proxyPort
  proxyPort(8190)
  ```
  (ou `google.colab.kernel.proxyPort(8190)` / `output.serve_kernel_port_as_window(8190)` com link clicável e texto claro em PT-BR).
- Exibir banner bem visível de **Encerramento Seguro**: orientar o usuário a aguardar a conclusão do take atual, confirmar que o arquivo apareceu no Drive e clicar em **`Runtime → Disconnect and delete runtime`** ao encerrar a sessão.

### Célula 4 (Opcional) — Anti-Idle & Diagnóstico Rápido
- Snippet JavaScript comentado/instrucional em PT-BR para colar no console do navegador caso o usuário queira prevenir desconexão por inatividade durante lotes longos.
- Comando rápido para inspecionar `nvidia-smi`, fila e últimas linhas de `/tmp/comfyui.log` e `/tmp/novelastudio.log`.

## Regras de Qualidade do `.ipynb`
- Formato válido `nbformat: 4`, `nbformat_minor: 5`, metadados mínimos com acelerador GPU sugerido.
- **Nunca** incluir outputs executados, tokens Hugging Face em texto claro ou chaves de API. Caso um repositório exija token, ler de `google.colab.userdata.get("HF_TOKEN")` com fallback opcional.
- Todas as descrições, markdown cells e prints em PT-BR.

## Checklist de Verificação
- [ ] `python3` consegue parsear `notebook/NovelaStudio_Colab.ipynb` como JSON válido (`nbformat == 4`).
- [ ] Total de células de código está entre 3 e 4.
- [ ] Nenhum output residual nem segredo (`hf_`, `AIza`, `sk-`) presente no arquivo.
- [ ] Referências exatas presentes para portas `8188` e `8190`, `NOVELA_STORAGE_ROOT`, `proxyPort(8190)`, os 4 pesos quantizados do MiniMax H3 e aviso `Disconnect and delete runtime`.
