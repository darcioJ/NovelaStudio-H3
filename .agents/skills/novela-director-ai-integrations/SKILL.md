---
name: novela-director-ai-integrations
description: >-
  Use esta skill ao implementar ou alterar integrações com APIs externas do NovelaStudio H3:
  Agente Diretor/Roteirista via Gemini API (gemini-helium) com proteção não-destrutiva de prompts,
  síntese/conversão de voz ElevenLabs (STS/TTS), adaptadores modulares de fallback para vídeo em
  nuvem (Wan 3.0 / Kling) e armazenamento seguro de chaves de API.
---

# Integrações IA: Diretor Gemini, ElevenLabs e Fallbacks Cloud

## Objetivo
Integrar serviços externos opcionais mantendo o fluxo local totalmente funcional sem chaves, protegendo rigidamente os prompts do usuário e impedindo qualquer vazamento de credenciais.

## 1. Agente Diretor / Roteirista (Gemini API — `gemini-helium`)

### Modo A: Otimização de Prompt (Ação Explícita)
- Acionado **exclusivamente** pelo botão **"Otimizar Prompt com Diretor IA"** na UI. Nunca executar automaticamente ao enviar um take para a fila.
- Transforma a descrição em PT-BR em um prompt enxuto de **35 a 70 palavras** otimizado para MiniMax H3:
  - Direção visual/câmera/iluminação/ação em inglês conciso.
  - Falas em **Português (PT-BR)** preservadas literalmente entre aspas (`"..."`).
  - Referências de elenco/locação vinculadas como `@image1`..`@image9`.
- Retorna `{ prompt_original, prompt_otimizado, avisos, tags_preservadas }` para que a UI mostre preview/comparação e botão de reverter.

### Guardrails Obrigatórios de Não-Destrutividade
Implementar validador determinístico **antes e depois** da chamada ao Gemini:
1. Extrair do `prompt_original`:
   - Timecodes (ex.: `00:00`, `0:03-0:06`, `[0s-3s]`);
   - Tags literais de controle, em especial `[SILENT FOOTAGE, NO DIALOGUE, LIPS REMAIN CLOSED]`;
   - Placeholders `@image1`..`@image9`;
   - Falas entre aspas (`"..."`).
2. Validar que todos os elementos extraídos continuam presentes **sem alteração** no `prompt_otimizado`.
3. Se o modelo omitir ou alterar qualquer elemento protegido, **não sobrescrever** o prompt silenciosamente: sinalizar em `avisos` e/ou reanexar/rejeitar a sugestão exigindo revisão explícita do usuário.

### Modo B: Roteiro de Cena (Quebra em Takes)
- Recebe descrição de cena em PT-BR + lista de entidades selecionadas (personagens e locação) + parâmetros alvo (resolução, aspect ratio).
- Solicita saída JSON estruturada e valida com Pydantic: lista de takes contendo `ordem`, `tipo_workflow` (`I2V_FirstFrame`, `I2V_FirstLastFrame`, `Omni_Ref2VA_Audio`, `Text2Video`), `titulo`, `prompt_visual`, `fala_ptbr` (opcional), `personagem_falante` (opcional), `referencias_sugeridas` (`@imageN`), `movimento` e `duracao_estimada_s`.
- Nunca enfileira automaticamente sem aprovação do usuário; a UI permite editar, remover, reordenar e então clicar em "Enviar Lote para a Fila".

## 2. ElevenLabs API (STS / TTS)

- Suportar dois fluxos vinculados ao `elevenlabs_voice_id` do personagem:
  - **TTS:** texto de fala em PT-BR → arquivo `.mp3`/`.wav`.
  - **STS (Speech-to-Speech):** áudio-guia enviado pelo usuário → voz clonada do personagem.
- Salvar automaticamente o áudio gerado em `<NOVELA_STORAGE_ROOT>/Áudios/` com metadados (personagem, texto, data).
- Encadear com o pipeline de áudio (`audio-ffmpeg-pipeline`) para devolver imediatamente duração, respiro sugerido e contagem de frames, permitindo envio em 1 clique para `Omni_Ref2VA_Audio`.
- Tratar erros de cota/chave inválida/timeout retornando mensagens acionáveis em PT-BR.

## 3. Fallbacks Modulares de Vídeo em Nuvem (Wan 3.0 / Kling)

Definir uma interface abstrata (`CloudVideoAdapter`) para manter provedores desacoplados:
- `provider_name: str`
- `is_configured() -> bool`
- `async submit(take_request) -> str` (retorna `external_job_id`)
- `async poll_status(external_job_id) -> CloudJobStatus`
- `async download_result(external_job_id, dest_path) -> Path`

Regras:
- Desativados por padrão; nunca usar automaticamente sem autorização ou escolha explícita do usuário para aquele take pontual.
- Registrar no sidecar `.json` do take qual provedor gerou o `.mp4` (`comfyui_local`, `wan3`, `kling`).
- Estruturar adapters separados (`wan3_adapter.py`, `kling_adapter.py`) para facilitar troca de endpoint/schema sem tocar no restante do backend.

## 4. Segurança de Credenciais

- Aceitar chaves via variáveis de ambiente (`GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `WAN3_API_KEY`, `KLING_API_KEY`) ou salvas pelo usuário em `<NOVELA_STORAGE_ROOT>/Config/secrets.json` (fora do repositório Git).
- Em `GET /api/config`, nunca retornar a chave em texto claro — retornar apenas `configured: true/false` e máscara (ex.: `••••1234`).
- Criar filtro/helper de log para garantir que headers `Authorization`, `xi-api-key` ou query params `key=` nunca sejam logados.

## Checklist de Verificação
- [ ] Teste unitário do guardrail não-destrutivo garantindo detecção quando um mock do Gemini remove `[SILENT FOOTAGE, NO DIALOGUE, LIPS REMAIN CLOSED]`, um timecode, `@image2` ou uma fala entre aspas.
- [ ] Teste do Modo Roteiro validando parsing Pydantic da resposta mockada do Gemini e tratamento de JSON inválido.
- [ ] Teste mockado do ElevenLabs (TTS e STS) confirmando persistência do áudio e cálculo imediato de duração/frames.
- [ ] Teste do contrato `CloudVideoAdapter` para provedor mockado.
- [ ] Teste garantindo que `GET /api/config` mascara todas as chaves e nunca expõe valores crus.
