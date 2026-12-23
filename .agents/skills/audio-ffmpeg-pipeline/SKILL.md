---
name: audio-ffmpeg-pipeline
description: >-
  Use esta skill ao implementar ou alterar leitura de duração de arquivos de áudio (.wav/.mp3),
  cálculo automático de frames com respiro dramático, concatenação de takes/cenas via ffmpeg,
  organização persistente de vídeos no Google Drive (Cap_XX/Cena_YY/Take_ZZ.mp4) ou exportação
  em pacote .zip por cena.
---

# Pipeline de Áudio e FFmpeg

## Objetivo
Calcular com precisão a duração de vídeo a partir de áudios de fala, concatenar takes com segurança via `ffmpeg` (sem depender de nós instáveis do ComfyUI) e organizar os arquivos renderizados de forma previsível no Google Drive.

## 1. Leitura de Duração e Cálculo de Frames

### Ordem de Leitura
1. **Primário:** `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 <arquivo>` (via `asyncio.create_subprocess_exec`, nunca `shell=True`).
2. **Fallback 1:** `mutagen` (`.wav`/`.mp3`).
3. **Fallback 2:** `librosa.get_duration(path=...)` (apenas se disponível e os anteriores falharem).

### Fórmula Obrigatória
```python
segundos_totais = duracao_audio_s + margem_respiro_s  # padrão: 1.5s (faixa usual 1.5s–2.0s)
total_frames = round(fps * segundos_totais) + 1
```

### Validações
- Rejeitar arquivos corrompidos, vazios ou com duração `<= 0` retornando erro legível em PT-BR.
- Expor na API um endpoint de pré-cálculo (`duracao_audio_s`, `margem_respiro_s`, `segundos_totais`, `fps`, `total_frames`) para a UI exibir antes de enfileirar.
- Validar teto configurável de frames/segundos para evitar estouro de VRAM na L4 (ex.: emitir alerta/bloqueio claro quando exceder o limite seguro do workflow).

## 2. Concatenação de Takes via `ffmpeg`

Nunca confiar em `concat -c copy` direto se os takes puderem diferir em codec, taxa de amostragem ou existência de trilha de áudio.

### Procedimento Seguro
1. Verificar cada take com `ffprobe`: resolução, fps, pix_fmt e presença de stream de áudio.
2. Normalizar para perfil comum antes da concatenação (usar filtro `concat` ou transcodificação intermediária padronizada):
   - Vídeo: `libx264`, `-pix_fmt yuv420p`, resolução alvo (ex.: `1280x720` ou `720x1280`), fps constante.
   - Áudio: `aac`, `48000 Hz`, estéreo (`-ac 2`). Se um take for silencioso (sem trilha de áudio), injetar silêncio sintético com `anullsrc` na duração exata do vídeo para não quebrar o filtro `concat`.
3. Usar `asyncio.create_subprocess_exec` com lista de argumentos (proteção contra command injection em nomes de arquivo com espaços/acentos) e capturar `stderr` em caso de falha para reportar diagnóstico claro em PT-BR.
4. Gravar o resultado primeiro em arquivo temporário (`.tmp.mp4`) e mover atomicamente (`os.replace`) para o destino final.

## 3. Estrutura Persistente no Google Drive

Respeitar sempre a variável de ambiente `NOVELA_STORAGE_ROOT` (padrão `/content/drive/MyDrive/NovelaStudio`).

```text
<NOVELA_STORAGE_ROOT>/
└── Capítulos/
    └── Cap_01/
        └── Cena_01/
            ├── Take_01.mp4
            ├── Take_01.json        # sidecar com prompt, seed, workflow, áudio, resolução, timestamp
            ├── Take_02.mp4
            ├── Take_02.json
            ├── Cena_01_Completa.mp4 # saída da concatenação via ffmpeg
            └── Cena_01.zip          # gerado sob demanda para download
```

### Regras de Nomenclatura e Sidecar
- Sanitizar/formatar índices com zero à esquerda (`Cap_01`, `Cena_02`, `Take_03`); suportar mais de 99 itens sem truncar.
- Ao concluir um take, sempre gravar o `.json` sidecar ao lado do `.mp4` contendo no mínimo: `id`, `capitulo`, `cena`, `take`, `workflow`, `prompt_original`, `prompt_usado`, `seed`, `fps`, `total_frames`, `duracao_s`, `resolucao`, `aspect_ratio`, `movimento`, `referencias`, `audio_path` e `criado_em`.
- Nunca sobrescrever um take aprovado silenciosamente: oferecer incremento de versão ou confirmação explícita ao regerar.

## 4. Exportação em `.zip` por Cena
- Empacotar todos os `.mp4` da cena (e opcionalmente os sidecars `.json`) preservando nomes legíveis.
- Gerar em diretório temporário ou streamar sem estourar memória RAM.
- Garantir remoção de temporários após erro ou conclusão (se não for mantido em cache).

## Checklist de Verificação
- [ ] Gerar áudio sintético `.wav` (ex.: `ffmpeg -f lavfi -i sine=duration=3.2 ...`) e validar que o cálculo com `margem=1.5s` e `fps=24` retorna exatamente `round(24 * 4.7) + 1 = 114` frames.
- [ ] Gerar 2 vídeos curtos sintéticos (um com áudio e outro **sem** áudio) e validar que a concatenação via `ffmpeg` produz um `.mp4` reproduzível com `yuv420p` e áudio contínuo.
- [ ] Validar criação da hierarquia `Capítulos/Cap_01/Cena_01/Take_01.mp4` + `Take_01.json` sob `NOVELA_STORAGE_ROOT` temporário (`tmp_path`).
- [ ] Validar conteúdo e integridade do `.zip` exportado da cena.
