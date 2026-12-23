---
name: studio-frontend-ptbr
description: >-
  Use esta skill ao criar ou modificar o frontend web em React, TypeScript, Tailwind CSS e Vite
  do NovelaStudio H3, incluindo as abas de geração (I2V, Omni Ref2VA, Modo Diretor, Imagem sem
  Censura), Biblioteca de Elenco/Locações, Painel de Fila/Galeria, textos 100% PT-BR e
  compatibilidade com o proxy do Google Colab (proxyPort 8190).
---

# Frontend Estúdio Web (100% PT-BR + Proxy Colab)

## Objetivo
Construir uma interface moderna, responsiva e **100% em Português (PT-BR)** servida pelo FastAPI na porta `8190`, totalmente funcional atrás do proxy HTTPS dinâmico do Google Colab (`google.colab.kernel.proxyPort(8190)`).

## 1. Compatibilidade Obrigatória com o Proxy do Colab

O proxy do Colab serve o app sob uma URL dinâmica com subcaminho/origem HTTPS própria. Qualquer URL absoluta local quebrará no Colab.

- Em `vite.config.ts`: definir `base: './'`.
- Em todas as chamadas HTTP: usar caminhos relativos (`./api/...` ou `api/...`), **nunca** `http://localhost:8190`, `http://127.0.0.1:8190` ou `8188`.
- Para WebSocket em tempo real:
  ```ts
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const basePath = window.location.pathname.replace(/\/+$/, '');
  const wsUrl = `${protocol}//${window.location.host}${basePath}/ws/queue`;
  ```
- Configurar fallback de SPA no FastAPI para servir `frontend/dist/index.html` sem interceptar `/api/*` nem `/ws/*`.
- Implementar reconexão automática com backoff leve no WebSocket e indicador visual de conexão.

## 2. Abas / Módulos Obrigatórios

| Aba (rótulo PT-BR) | Funcionalidades Essenciais |
| :--- | :--- |
| **I2V** | Upload/seleção de Frame Inicial (e Frame Final opcional para `I2V_FirstLastFrame`), prompt, seed, resolução (`480p`/`720p`/`1080p`), aspect ratio (`16:9`/`9:16`), movimento (`fixo/guan`, `baixo`, `medio`, `alto`) e botão **"Otimizar Prompt com Diretor IA"**. |
| **Modo Omni (`Ref2VA`)** | Slots visuais `@image1`..`@image9` com clique rápido no elenco/locações, vídeo de referência opcional, upload de `.wav`/`.mp3` ou geração inline via ElevenLabs, e painel exibindo duração do áudio + respiro (`+1.5s`–`+2.0s`) + total de frames calculado. |
| **Modo Diretor** | Campo de descrição da cena em PT-BR + seleção de entidades → chama `gemini-helium` → exibe cartões editáveis de takes individuais → aprovação e botão "Enviar Lote para a Fila". |
| **Imagem sem Censura** | Aba opcional (`P-H3-Image`/FLUX) para gerar/editar frames estáticos dramáticos e enviá-los em 1 clique como Frame Inicial no I2V ou slot `@imageN` no Omni. |
| **Elenco & Locações** | CRUD completo de personagens (nome, prompt-âncora EN, `voice_id` ElevenLabs, 4 fotos: Close, Frente, Perfil, Costas) e locações (fotos amplas). |
| **Fila & Galeria** | Progresso do take ativo via WebSocket, lista da fila com cancelar/reordenar pendentes, player de vídeo integrado, botões **"Regerar com mesma Seed"** e **"Regerar com Nova Seed"**, concatenação da cena via `ffmpeg`, download individual `.mp4` e pacote `.zip`. |
| **Configurações** | Gestão de chaves de API (Gemini, ElevenLabs, Wan 3.0, Kling) sempre mascaradas, status de VRAM/ComfyUI, margem padrão de respiro dramático e fps padrão. |

## 3. Regras de UX e Proteção de Prompt

- **Botão explícito "Otimizar Prompt com Diretor IA":** ao clicar, abrir diff/preview lado a lado (Original × Otimizado), destacar eventuais avisos de tags protegidas e exigir confirmação ("Aplicar Prompt") com botão "Restaurar Original".
- **Indicador de Saúde e VRAM:** barra superior compacta mostrando status do ComfyUI (Online/Offline/Carregando), GPU/VRAM livre vs. usada e aviso claro quando a execução estiver ocupada (1 job por vez).
- **Lembrete de Encerramento Seguro:** aviso discreto e visível em Configurações/Rodapé lembrando de usar `Disconnect and delete runtime` no Colab ao finalizar para não consumir unidades de computação.
- **Idioma 100% PT-BR:** rótulos, placeholders, tooltips, toasts, estados vazios e mensagens de erro em PT-BR natural (mantendo apenas siglas técnicas universais como `I2V`, `Ref2VA`, `VRAM`, `Seed`, `FPS`).

## 4. Organização Recomendada (`frontend/src/`)

- `components/` — componentes reutilizáveis (seletor de entidades `@imageN`, player, modal de diff de prompt, indicador de VRAM).
- `features/` — um diretório por módulo/aba (`i2v`, `omni`, `director`, `uncensored-image`, `library`, `queue-gallery`, `settings`).
- `services/api.ts` — cliente HTTP tipado com base relativa.
- `hooks/useQueueSocket.ts` — hook WebSocket resiliente.
- `types/` — tipos TypeScript espelhando schemas Pydantic do backend.

## Checklist de Verificação
- [ ] `npx tsc --noEmit` passa sem erros.
- [ ] `npm run build` gera `dist/` sem erros nem avisos críticos.
- [ ] Busca por `localhost:8190`, `127.0.0.1:8190`, `localhost:8188` ou `127.0.0.1:8188` em `frontend/src/` retorna zero ocorrências.
- [ ] `vite.config.ts` contém `base: './'`.
- [ ] Revisão rápida confirma todos os rótulos e estados visíveis em PT-BR.
