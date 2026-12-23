# Executar no Google Colab

O notebook `notebook/NovelaStudio_Colab.ipynb` prepara o ambiente de GPU, instala as dependências e expõe a interface web pelo proxy de porta do Colab.

## Preparação

1. Abra o notebook no Google Colab e selecione um runtime com GPU. L4 de 24 GB é o perfil recomendado; A100 também é detectada.
2. Execute as células sequencialmente e autorize a montagem do Google Drive.
3. Na primeira célula, informe `NOVELASTUDIO_REPO_URL` como variável de ambiente do runtime para clonar este repositório. Se não definir a variável, o notebook tenta localizar a pasta/ZIP `NovelaStudioSource` no Drive e então solicita uma URL.
4. Aguarde instalação do ComfyUI, custom nodes, dependências e pesos MiniMax H3. O download ocupa bastante espaço e depende da disponibilidade dos repositórios Hugging Face.
5. A última célula inicia ComfyUI na porta `8188` e FastAPI na `8190`; depois apresenta o link público temporário da interface via `google.colab.kernel.proxyPort(8190)`.

O código e os modelos ficam no disco efêmero do runtime. Biblioteca, configuração e takes são gravados em `/content/drive/MyDrive/NovelaStudio`.

## Chaves e uso do link

Configure Gemini e ElevenLabs na aba **Configurações** ou defina `GEMINI_API_KEY` e `ELEVENLABS_API_KEY` como variáveis de ambiente do runtime antes de iniciar o backend. A chave fica no armazenamento do Drive quando salva pela interface.

O link `proxyPort` dá acesso à aplicação enquanto o runtime está ativo. Compartilhe-o somente com pessoas autorizadas: a aplicação não tem autenticação de usuários.

## Manter o runtime ativo e encerrar

Use apenas os mecanismos de atividade permitidos pelo próprio Colab e mantenha a sessão aberta enquanto a geração estiver em andamento. Não dependa de automações de clique ou scripts para contornar os limites de inatividade do Colab.

Ao terminar, interrompa os processos do ComfyUI e FastAPI se ainda estiverem ativos e use **Desconectar e excluir ambiente de execução** no menu do Colab. Isso libera a GPU e encerra o link temporário. Os arquivos já gravados no Drive permanecem disponíveis.

## Diagnóstico

- Backend: consulte `/api/health` pelo link da interface.
- Se o ComfyUI não iniciar, examine `/tmp/comfyui.log` no runtime.
- Se o FastAPI não iniciar, examine `/tmp/novelastudio.log`.
- Se o armazenamento persistente falhar, confirme que o Drive está montado em `/content/drive` e que a conta tem espaço disponível.
- Se houver falta de VRAM, reduza resolução ou duração e confirme que os modelos quantizados correspondem aos workflows da pasta `workflows/`.
