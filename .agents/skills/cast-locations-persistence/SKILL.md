---
name: cast-locations-persistence
description: >-
  Use esta skill ao implementar ou alterar a Biblioteca de Elenco (personagens) e Locações
  (cenários), persistência de entidades, fila e histórico de takes no Google Drive/SQLite,
  atribuição automática de slots @image1..@image9 por clique rápido e regeneração por seed.
---

# Biblioteca de Elenco, Locações e Persistência

## Objetivo
Manter consistência visual e sonora de personagens e cenários entre capítulos e sessões efêmeras do Colab, garantindo persistência segura sob `NOVELA_STORAGE_ROOT` (padrão `/content/drive/MyDrive/NovelaStudio`).

## 1. Estrutura de Diretórios no Armazenamento

```text
<NOVELA_STORAGE_ROOT>/
├── Elenco/<personagem_slug>/
│   ├── close.<ext>
│   ├── frente.<ext>
│   ├── perfil.<ext>
│   └── costas.<ext>
├── Locações/<locacao_slug>/
│   └── ref_01.<ext> ...
├── Áudios/
├── Capítulos/Cap_XX/Cena_YY/
├── Config/
│   └── secrets.json          # fora do Git
└── DB/
    └── novelastudio.db       # metadados (personagens, locações, fila, takes)
```

## 2. Modelagem de Entidades

### Personagem (`Character`)
- `id`, `slug`, `nome` (PT-BR, ex.: *Alana*, *Samir*, *Dante*)
- `prompt_ancora_en` (descrição física fixa em inglês para consistência)
- `elevenlabs_voice_id` (opcional)
- `fotos`: mapa tipado com até 4 ângulos: `close`, `frente`, `perfil`, `costas` (caminhos relativos ao `NOVELA_STORAGE_ROOT` para portabilidade)
- `criado_em`, `atualizado_em`

### Locação (`Location`)
- `id`, `slug`, `nome` (PT-BR)
- `prompt_ancora_en` (descrição fixa de ambiente/iluminação em inglês)
- `fotos`: lista de caminhos relativos de fotos amplas de referência
- `criado_em`, `atualizado_em`

### Job de Fila / Take (`QueueJob`)
- `id`, `status` (`pendente`, `executando`, `concluido`, `erro`, `cancelado`)
- `capitulo`, `cena`, `take`, `workflow`, `provider`
- `prompt_original`, `prompt_usado`, `seed`, `resolucao`, `aspect_ratio`, `movimento`, `fps`, `total_frames`
- `referencias` (lista ordenada de slots `@image1`..`@image9` com origem `elenco`/`locacao`/`upload`)
- `audio_path`, `output_video_path`, `erro_mensagem`, `tentativas`
- `criado_em`, `atualizado_em`

## 3. Cuidados com SQLite no Google Drive (FUSE)

Google Drive montado via FUSE no Colab tem latência maior e não suporta bem concorrência/WAL:
- **Não usar `PRAGMA journal_mode=WAL`** diretamente sobre `/content/drive/...` (risco de lock e corrupção).
- Usar `PRAGMA journal_mode=DELETE` e `busy_timeout`, **ou** manter o SQLite ativo em disco local (`/tmp/novelastudio.db`) com backup atômico (`sqlite3.backup()` + rename) para `<NOVELA_STORAGE_ROOT>/DB/novelastudio.db` após cada mutação relevante.
- Para imagens e arquivos JSON de configuração/sidecar, gravar primeiro em arquivo temporário no mesmo diretório e concluir com `os.replace` (escrita atômica).
- Armazenar sempre **caminhos relativos** dentro do banco/JSON, nunca prefixos absolutos fixos de `/content/drive/...`, para que o mesmo acervo funcione em desenvolvimento local e no Colab.

## 4. Seleção por Clique Rápido (`@image1`..`@image9`)

- Ao clicar em um personagem (ou foto específica de ângulo) ou locação na montagem do take:
  1. Alocar o próximo slot livre de `@image1` até `@image9` (máximo 9 referências no Modo Omni; impedir duplicidade acidental da mesma foto).
  2. Registrar a origem e o ângulo no payload de referências do take.
  3. Permitir inserir opcionalmente o trecho `prompt_ancora_en` com marcação `@imageN`, **sem apagar** o texto já digitado pelo usuário nem tags protegidas.
- Ao remover uma referência, permitir reordenar/recompactar slots de forma explícita (ou avisar se o prompt citar `@imageN` removido).

## 5. Recuperação de Fila e Regeneração por Seed

- Ao iniciar o backend, qualquer job encontrado com status `executando` (sessão anterior interrompida) deve ser reclassificado como `erro` (com mensagem PT-BR "Interrompido por reinício do servidor") ou recolocado como `pendente` apenas se o usuário acionar retry — nunca travar a fila eternamente.
- **Regerar com mesma Seed:** clona todos os parâmetros do take mantendo `seed` exata e incrementa/versiona o nome do take para não sobrescrever o anterior sem confirmação.
- **Regerar com Nova Seed:** clona parâmetros gerando nova `seed` aleatória segura.

## Checklist de Verificação
- [ ] Testes de CRUD completo para Personagens (incluindo upload/substituição/remoção das 4 fotos) e Locações usando `NOVELA_STORAGE_ROOT` em `tmp_path`.
- [ ] Teste comprovando que caminhos persistidos são relativos e não dependem de `/content/drive`.
- [ ] Teste de alocação de slots `@image1`..`@image9` respeitando o limite de 9 e preservando texto existente no prompt.
- [ ] Teste de reinício do serviço garantindo que job preso em `executando` não bloqueia a fila.
- [ ] Teste das ações "Regerar com mesma Seed" e "Regerar com Nova Seed".
