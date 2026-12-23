# NovelaStudio H3

Estúdio web em português para planejar e produzir takes de novela com MiniMax H3 no ComfyUI. A aplicação combina uma interface React, um backend FastAPI e persistência local ou no Google Drive.

## O que inclui

- Geração I2V com primeiro frame e modo Omni `Ref2VA` com áudio e referências `@image1` a `@image9`.
- Templates MiniMax H3 incluídos em `workflows/`, carregados automaticamente pelo backend. Também é possível importar workflow JSON pela interface.
- Validação dos nós e entradas do workflow via ComfyUI `/object_info` antes da geração.
- Biblioteca persistente de personagens e locações, organização `Capítulos/Cap_XX/Cena_YY/Take_ZZ.mp4` e metadados JSON por take.
- Cálculo de frames a partir da duração do áudio, com FPS e margem de respiro configuráveis.
- Extração do último frame com FFmpeg para continuidade entre takes.
- Integrações opcionais com Gemini (`gemini-helium`) para otimizar prompts e dividir cenas e com ElevenLabs para TTS/STS.
- Atualizações da fila via WebSocket e galeria de takes.

## Requisitos

- Python 3.11 ou superior.
- Node.js 20 ou superior e npm.
- FFmpeg com `ffmpeg` e `ffprobe` disponíveis no `PATH`.
- ComfyUI acessível em `http://127.0.0.1:8188`, com os modelos MiniMax H3 e nós necessários instalados.
- GPU NVIDIA compatível recomendada para o ComfyUI. O notebook Colab foi preparado para L4 de 24 GB ou A100.

## Executar localmente

Instale o FFmpeg (por exemplo, `brew install ffmpeg` no macOS) e prepare o backend:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8190
```

Em outro terminal, inicie o frontend de desenvolvimento:

```bash
cd frontend
npm ci
npm run dev
```

Abra `http://127.0.0.1:5173`. O Vite encaminha `/api` e `/ws` ao FastAPI na porta `8190`. Para servir a interface pelo próprio FastAPI, execute `npm run build` em `frontend/` e abra `http://127.0.0.1:8190`.

O backend usa `http://127.0.0.1:8188` para o ComfyUI. Ajuste `COMFYUI_URL` e `COMFYUI_WS_URL` se a instalação usar outro endereço.

## Google Colab

Abra [`notebook/NovelaStudio_Colab.ipynb`](notebook/NovelaStudio_Colab.ipynb) no Colab e execute as células na ordem. O notebook prepara o ComfyUI e os modelos, instala as dependências, monta o Drive e expõe o estúdio pela porta `8190`. Leia [`docs/COLAB.md`](docs/COLAB.md) antes da primeira execução.

## Configuração e dados

O armazenamento persistente é definido por `NOVELA_STORAGE_ROOT`. No Colab, o padrão é `/content/drive/MyDrive/NovelaStudio`; se o Drive não estiver montado, o backend usa `./data`. Veja [`docs/CONFIGURACAO.md`](docs/CONFIGURACAO.md) para variáveis, credenciais e layout dos arquivos.

As chaves Gemini e ElevenLabs podem ser fornecidas pela aba Configurações ou por variáveis de ambiente `GEMINI_API_KEY` e `ELEVENLABS_API_KEY`. O endpoint de configuração retorna apenas estado mascarado. Não coloque chaves em arquivos versionados.

## API

O FastAPI oferece documentação interativa em `/docs` e schema OpenAPI em `/openapi.json`. A lista resumida de rotas está em [`docs/API.md`](docs/API.md).

## Verificações

```bash
cd frontend && npm run build
cd ../backend && python -m compileall -q .
```

Os templates JSON ficam em `workflows/`. O workflow ativo pode ser personalizado na interface; workflows customizados precisam corresponder aos nós instalados na versão do ComfyUI em uso.

## Estrutura do projeto

```text
backend/       API FastAPI, integrações e persistência
frontend/      Interface React, TypeScript, Tailwind e Vite
notebook/      Launcher para Google Colab
workflows/     Templates MiniMax H3 em formato API
docs/          Guias de configuração, operação e API
```

## Segurança

O projeto não implementa autenticação de usuários. Execute o backend em ambiente confiável e não exponha diretamente a porta `8190` à Internet sem colocar uma camada de autenticação e controle de acesso. Credenciais e mídias ficam no armazenamento configurado; mantenha esse diretório fora do Git e proteja o acesso ao Drive.
