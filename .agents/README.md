# AGENTS — Skills do NovelaStudio H3

Esta pasta reúne as **skills sob demanda** do projeto **NovelaStudio H3**, conectadas ao Antigravity por meio do arquivo `.agents/skills.json` na raiz do repositório.

> As regras globais e sempre ativas do projeto ficam em [`GEMINI.md`](../GEMINI.md) na raiz do workspace.

## Skills Disponíveis

| Skill | Finalidade |
| :--- | :--- |
| [`comfyui-minimax-h3-bridge`](./skills/comfyui-minimax-h3-bridge/SKILL.md) | Ponte FastAPI ↔ ComfyUI (`127.0.0.1:8188`), templates JSON, validação pré-voo via `/object_info`, fila sequencial e controle de VRAM na L4. |
| [`audio-ffmpeg-pipeline`](./skills/audio-ffmpeg-pipeline/SKILL.md) | Leitura de duração de áudio, cálculo `fps * segundos + 1` com respiro dramático, concatenação via `ffmpeg`, organização `Cap_XX/Cena_YY/Take_ZZ.mp4` e `.zip`. |
| [`novela-director-ai-integrations`](./skills/novela-director-ai-integrations/SKILL.md) | Integração não-destrutiva com Gemini (`gemini-helium`), ElevenLabs (STS/TTS), fallbacks modulares Wan 3.0 / Kling e gestão segura de chaves. |
| [`cast-locations-persistence`](./skills/cast-locations-persistence/SKILL.md) | CRUD de Elenco e Locações, persistência segura no Google Drive/SQLite, preenchimento rápido `@image1`..`@image9` e histórico/regeneration por seed. |
| [`studio-frontend-ptbr`](./skills/studio-frontend-ptbr/SKILL.md) | Frontend React + TypeScript + Tailwind + Vite 100% PT-BR, abas do estúdio, compatibilidade com `google.colab.kernel.proxyPort(8190)` e galeria/fila em tempo real. |
| [`colab-l4-launcher`](./skills/colab-l4-launcher/SKILL.md) | Notebook `notebook/NovelaStudio_Colab.ipynb` (3 a 4 células), montagem do Drive, pesos quantizados do MiniMax H3, proxy, anti-idle e encerramento seguro. |

## Como adicionar uma nova skill

1. Crie `AGENTS/skills/<nome-em-kebab-case>/SKILL.md`.
2. Inicie o arquivo com frontmatter YAML contendo `name` (idêntico à pasta) e `description` (em terceira pessoa, indicando o que faz e quando ativar).
3. Mantenha o conteúdo focado em procedimentos, contratos e verificação — sem duplicar regras já presentes em `GEMINI.md`.
4. Atualize a tabela acima e a tabela final de `GEMINI.md`.
