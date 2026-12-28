# Roadmap Nexora (v0.1.0 → v1.0.0)

Fases conforme o briefing original do projeto (itens resumidos aqui). **Sem prazos prometidos.** Status reflete o código da árvore **`0.2.0-beta.3`**, publicada: commit `395915a` na `main` do repositório privado, tag `v0.2.0-beta.3` e pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários, editada para referir a imagem e o run). A CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); com autorização explícita, a imagem foi publicada **apenas** como pacote privado `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3`/`latest`; workflow `publish-ghcr-current.yml`, run 52363117144, com stack de teste no runner), deixando os pacotes público `ghcr.io/abacaximoon/nexora` e histórico `ghcr.io/abacaximoon/nexora-0.1` inalterados; não há deploy nem release pública. A subida real da stack em Docker no host do usuário e o upgrade com dados da 0.1 seguem sem teste. Validação local em [TASKS.md](TASKS.md): 362 unitários, integração 186/0, E2E Chromium 21/21. Registros datados de 28/12/2026 pertencem às árvores 0.1/0.2.0-beta.1 e valem como histórico; a tag `v0.2.0-beta.2` ficou como histórico, sem pré-release — sua CI passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário E2E 18 no Linux ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)). A tag `v0.1.0` e sua imagem GHCR privada são registros históricos da linha 0.1.

Legenda: **Entregue** · **Parcial** · **Pendente**

## v0.1.0 — Fundação — Entregue

- Monorepo npm workspaces (api, worker, web; database, shared, config, media, catalog), TypeScript estrito, scripts de build/typecheck/test.
- Schema Prisma com migrações aditivas/versionadas (pg_trgm, CHECKs, índices) e pipeline `prisma migrate`.
- Setup atômico (advisory lock do PostgreSQL + transação única + pastas reversíveis) com assistente de 12 etapas no frontend.
- Identidade base: argon2id, sessões opacas com hash no banco, cookie HttpOnly/SameSite/Secure condicional, lockout progressivo, limite por IP.
- Papéis + permissões + `LibraryAccess`, locais de armazenamento com status, skeleton do design system.
- Config validada (`packages/config`), `.env.example`, `generate-env.mjs` (segredos aleatórios; testado).
- **Ressalva:** tudo validado em Windows/dev; a via Docker/Linux segue sem execução.

## v0.2.0 — Biblioteca funcional — Entregue (com ressalva Docker/Linux)

- Identificação por nome de arquivo/pasta + FFprobe (resolução, codecs, HDR, faixas, duração, capítulos).
- Upload básico (tus creation) com validações de protocolo e reserva de espaço.
- Indexação/registro obra→versão→arquivo, bibliotecas com múltiplos diretórios, scan preservando arquivos.
- Catálogo navegável: Início com fileiras, Explorar/busca com filtros, detalhe de filme e série.
- **Direct Play MP4** com HTTP Range (200/206/416/HEAD) no player customizado (atalhos, PiP, tela cheia, velocidade).
- Progresso, retomada, histórico, favoritos e "minha lista".
- Administração essencial: visão geral real, bibliotecas, armazenamento, usuários/papéis, sessões, logs e jobs.
- Aceitação verificada (registro 28/12/2026): integração com PostgreSQL/Redis/FFmpeg reais e E2E Playwright. Na linha 0.2.0-beta.1 as suítes foram ampliadas e reexecutadas no mesmo dia: **154 verificações de integração, 0 falhas** e **E2E 11/11 em duas execuções** (a segunda contra servidor recriado do zero). A execução histórica da linha 0.1 registrou 137 verificações e 10/10, com persistência confirmada após reinício de API/worker.

### v0.2.0-beta.1 — linha anterior de desenvolvimento (registro 28/12/2026, não publicada)

- **Duas interfaces completas** (Beta cinematográfica e Minimalista) sobre a mesma API, seleção por usuário + padrão do servidor em Administração → Aparência, com `data-ui`/tokens `ui-*` e carregamento sob demanda do bundle da Beta.
- **Assistente de instalação novo**: modos rápido (4 etapas) e avançado (11 etapas), progresso em %, validação em tempo real, resumo editável e retomada por rascunho (sem senha persistida). Metadados externos e transcodificação seguem não implementados — o assistente informa.
- Apresentação "Nexora 0.2.0 Beta" com selo BETA e aviso de versão de desenvolvimento (login/wizard/Configurações/Sobre/admin); `versionName` na API; versão única sincronizada por `npm run version:sync`.
- Correções da auditoria: player (retry, legendas pós-retry, "Mais"/painel em telas estreitas, progresso serializado, próximo episódio pelo backend), uploads (polling em lote, até 500 itens, aviso de rede), diálogos, acessibilidade, busca (limite 200, Voltar na biblioteca), cache/otimismo, permissões do Content Manager; duas migrações aditivas (`ui_variant`, `default_accent_color`).
- Docker/Compose consolidados em um único `compose.yaml` com build local e `NEXORA_DATA_PATH` (removidos os 4 arquivos compose antigos e `Dockerfile.download`). **Não executado em Docker nesta fase.**

### v0.2.0-beta.2 — linha anterior (tag mantida; CI com falhas conhecidas; sucedida por `0.2.0-beta.3`)

- **Envio automático por prioridade de destino**: cartão → biblioteca aberta → padrão da conta → **Não classificados**; sem alternativa, Caixa de Entrada; o destino escolhido nunca é substituído em silêncio.
- **Biblioteca de sistema "Não classificados"**: única e protegida, criada no setup (ou sob primeira necessidade em instalação já configurada, nunca antes), compartilhada com Administrator e papéis que podem enviar.
- **Fim do limiar de importação**: `mode=auto` não exige `autoOrganize` nem confiança mínima (a 0.8 decide só o selo `MATCHED`/`NEEDS_REVIEW`); `identifyForImport` sempre dá obra própria sem agrupar por acaso.
- **Duplicados por conteúdo** (mesmo tamanho + SHA-256 na biblioteca) com política por conta: `REVIEW` (conflito na Caixa de Entrada) ou `SKIP` (descartado, "Já existe").
- **Movimentação lógica** (até 500 obras; nenhum arquivo é copiado/removido), **edição em lote** (ano/classificação/sinopse) e **exclusão de biblioteca com transferência prévia**.
- **Painel de transferências flutuante** (não modal, minimizável; 1–4 envios simultâneos, ajuste local no navegador), envio de **pasta por arraste**, rejeição antecipada de vazios/incompatíveis e **Configurações de envio** (biblioteca padrão, ocultar sistema vazia, política de duplicados).
- **Endurecimento de padrão de escuta**: API em `127.0.0.1` fora de contêiner e porta do Compose publicada só em loopback por padrão (`NEXORA_BIND_ADDRESS`); scripts de **ambientes isolados** (perfil Compose limpo e lançador local por perfil; cookies separam por host, não por porta; sem apagar dados).
- Migração aditiva `20270101000000_system_library_preferences`; E2E ampliado para 19 cenários + 2 opt-in (servidor extra limpo, nunca o de avaliação) e contas sorteadas por execução. **Resultados de execução desta árvore: registrados em `TASKS.md`.** A CI da tag `v0.2.0-beta.2` ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria, mas o build da imagem falhou na compilação web e o cenário 18 (menu com botão direito) falhou no Linux.

### v0.2.0-beta.3 — linha atual (pré-release privada com código-fonte e imagem Docker privada + imagem em pacote privado; sem deploy)

- Árvore que sucede a `0.2.0-beta.2` (tag mantida como histórico, sem pré-release); commit `395915a` na `main` privada, tag `v0.2.0-beta.3` e pré-release publicada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários, editada para referir a imagem e o run).
- Com autorização explícita, a imagem foi publicada **somente** no pacote **privado** `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3`/`latest`) pelo workflow manual `publish-ghcr-current.yml` (build, inspeção, stack de teste, publicação; [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); os pacotes `ghcr.io/abacaximoon/nexora` (público) e `ghcr.io/abacaximoon/nexora-0.1` (histórico) seguem inalterados; o Compose oficial da tag mantém o build local, e há caminho documentado com a imagem pronta (`latest`, Update do Dockge).
- Validação local (registro em `TASKS.md`): lint/typecheck/build sem erros, **362 unitários** (shared 22, media 59, API 133, worker 11, web 100, scripts 37), integração real **186 verificações, 0 falhas**, E2E Chromium **21/21 em perfis novos**. A CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); a stack de teste do run de publicação rodou no runner Linux — subir a stack **no host do usuário** e o upgrade real com dados da 0.1 seguem sem teste.

## v0.3.0 — Upload avançado — Parcial

Entregue:

- Upload **retomável** completo (64 MiB por bloco no cliente, pausa/continuação/cancelamento/reprocessamento, retomada de offset via HEAD, lock por upload, 409/411/413/423/507 tratados; retomada após F5 continua a **mesma** sessão ao reselecionar o mesmo arquivo, sem duplicar).
- Seleção de arquivos e **painel de transferências** persistente com velocidade, tempo estimado e histórico por usuário; flutuante e não modal na beta.2, com limite de envios simultâneos ajustável no navegador (1–4).
- **Destino automático de envio** por prioridade (cartão → biblioteca aberta → padrão → Não classificados) com destino explícito nunca substituído e preparação/recusa de espaço antes do envio (beta.2).
- **Política de duplicados** por conta (`REVIEW`/`SKIP`) verificada por conteúdo (mesmo tamanho + SHA-256) com a biblioteca travada; conflito marcado na Inbox e sobrevivendo a reprocessamentos; `SKIP` remove apenas o temporário do próprio envio após commit (beta.2).
- **Envio de pasta inteira** por arraste nativo (percorre subdiretórios) e pelo botão "Enviar pasta"; vazios e formatos não suportados são recusados com aviso antes de enviar (beta.2).
- **Caixa de Entrada**: pré-visualização (Range), edição da sugestão, reprocessar, commit (organizar, manter nome, versão, importação no lugar), ignorar/restaurar (lixeira lógica), flags `canEdit/canDecide/canRestore`.
- Organização automática na importação (hardlink atômico/cópia+renomeação) com duplicata por checksum SHA-256 direcionada à Inbox; na beta.2 a importação automática **não depende mais de limiar de confiança**.

Pendente/parcial:

- **Parcial** — duplicados: detecção por checksum **exato** (mesmo tamanho + SHA-256); fingerprint de conteúdo parcial fica pendente; a UI de conflitos na Inbox e o estado "Possível duplicata" no painel existem desde a beta.2.
- **Parcial** — retomada após F5 exige reselecionar o arquivo no navegador (estado tus no servidor persiste; a sessão retomada é a mesma).
- **Parcial** — editor em massa: desde a beta.2 há seleção múltipla (Shift), **movimentação entre bibliotecas** e **edição em lote** de ano/classificação/sinopse (até 500 obras por operação); outras edições em massa seguem pendentes.
- **Pendente** — limite de velocidade de upload no servidor.

## v0.4.0 — Organização e metadados — Parcial

Entregue adiantado: identificação automática por nome/pasta, **edição manual de metadados** (título, ano, sinopse, classificação, gêneros, `lockedFields` resistentes a re-scan), correção de episódio, dados técnicos via **FFprobe** e **scan** que mantém decisões do usuário.

Pendente:

- Provedores externos de metadados (TMDB; AniList para anime) com `ExternalMetadata`.
- Geração de pôsteres/miniaturas e artes (hoje: fallback com inicial do título).
- Coleções do usuário e **multi-versão na UI** (modelo de dados já suporta versões; falta gestão).
- Busca interativa de correspondência na Caixa de Entrada/detalhe.
- Animes avançados (fansubs, nomeações complexas), lixeira/restauração de obras.

## v0.5.0 — Player avançado — Parcial

Entregue: player customizado completo para Direct Play (resume com contagem, histórico, favoritos na face, legendas externas SRT/VTT convertidas em WebVTT, velocidade, PiP, atalhos de teclado, próximo episódio, painel técnico), dados de faixas/capítulos já armazenados e expostos pela API.

Pendente:

- **Troca de faixas de áudio** incorporadas no player (a UI avisa que depende de transcodificação).
- **Capítulos na UI** (dados prontos; sem navegação).
- Legendas ASS/SSA estilizadas e faixas embutidas como legenda.
- Nota: HLS.js já está integrado ao player **pronto** para o método HLS da v0.6; hoje o backend só responde `DIRECT_PLAY`.

## v0.6.0 — Transcodificação — Pendente

- Transcodificação/remux sob demanda (FFmpeg; tabelas `TranscodeSession` e permissão `playback.transcode` já no modelo).
- HLS real servindo as playlists que o player consome; perfis/qualidades.
- Aceleração por hardware (a detecção atual responde "não implementada").
- Fallback automático quando o navegador não decodifica (MKV/HEVC).

## v0.7.0 — Administração completa — Parcial

Entregue: visão geral com métricas reais (acervo/serviços/sistema/armazenamento), gestão de usuários/papéis/permissões com regras anti-escalada (`assertWithinActor`, lock de administradores), sessões com revogação, armazenamento, registros de auditoria e central de jobs (retry/cancel).

Pendente:

- Controle parental por classificação + PIN por perfil (hoje o Kids é só um papel; `access.ts` marca a filtragem para fase futura).
- 2FA.
- Backups/restauração primeiro-class (`/backups` e tabela `Backup` reservados).
- Diagnósticos mais amplos (testes de rede/proxy, verificação profunda de biblioteca, estado do worker na UI).

## v0.8.0 — Recursos compartilhados — Pendente

- Nexora Together: salas sincronizadas (`WatchRoom` no schema), **WebSocket** (inexistente — hoje há polling) e chat.
- Downloads para offline, PWA completa (service worker; manifest já existe).
- Notificações in-app (tabela pronta) e integrações/webhooks; API de plugins.

## v0.9.0 — Estabilização — Parcial

Entregue (registro datado de 28/12/2026, árvore 0.2.0-beta.1): suítes reais — unitários (**~218 passando + 1 skip**: shared 17, media 50+1 skip, api 78, worker 1, web 62, scripts 10), integração fim-a-fim (**154 verificações, 0 falhas**, incluindo upgrade desde a migração inicial e `migrate diff` sem diferença) e E2E Playwright **11/11 em duas execuções** (desktop + celular emulado, Chromium); **lint 0 erros/0 avisos**; typecheck limpo; build do web com chunk principal ~818 kB (aviso do Vite > 500 kB; `hls.js` ~597 kB só sob demanda). Persistência verificada após reinício (linha 0.1) e servidor recriado do zero na segunda execução de E2E. CI escrita (`ci.yml`: quality, e2e, docker validando o compose único sem push, audit), validada estaticamente com actionlint 1.7.12 e **executada com sucesso em 28/12/2026 na linha 0.1** (run 52238077854, commit `5dac6e1`/tag `v0.1.0`); a `0.2.0-beta.1` não chegou a rodar na CI (sem push na época). Na **beta.2** as suítes foram ampliadas (unitários por área nova, E2E com 19 cenários + 2 opt-in em servidor isolado, contas sorteadas), e sua CI, na tag `v0.2.0-beta.2`, passou em testes/integração e auditoria mas falhou no build da imagem e no cenário 18 ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)); resultados de execução local em `TASKS.md`. Na **beta.3** a CI passou em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)).

Pendente:

- **Validar a stack em Docker/Linux no ambiente real** (subida com o `compose.yaml` único, entrypoint/PUID/PGID em runtime, healthchecks, SIGTERM, montagens `:ro`, hardlink cross-volume real e upgrade 0.1→0.2 sobre volume antigo) — o build de imagem validado na CI (28/12/2026) refere-se aos arquivos **da linha 0.1**; o compose consolidado da 0.2 nunca foi construído/subido; execução e instalação (Dockge/Proxmox) a cargo do usuário.
- Auditoria de acessibilidade/teclado além do coberto no E2E; compatibilidade multi-navegador; simulações de migração em produção real e upgrade entre versões publicadas.

## v1.0.0 — Primeira versão estável — Pendente

- Apps nativos/clientes de TV sobre a API documentada.
- Publicação versionada: os workflows antigos (`publish-ghcr.yml`, `publish-download-image.yml`, dispatch manual com `confirm`) seguem travados na `v0.1.0` como histórico — **estrearam em 28/12/2026 publicando `v0.1.0` como pacote privado** (run 52238662305); desde a beta.3 há também o `publish-ghcr-current.yml` (main + `confirm` + tag SemVer ≥ 0.2 + CI verde), que publicou a imagem da `0.2.0-beta.3` no pacote **privado** `ghcr.io/abacaximoon/nexora-private` (run 52363117144). Semver pleno e notas de release **públicas** seguem pendentes.
- Multi-instância (locks compartilhados fora da memória), endurecimento (Swagger autenticado, se decidido), observabilidade.
- **Critérios de promoção para estável:** todas as fases v0.x com aceitação verificada, incl. CI verde na versão alvo (verde na `0.2.0-beta.3`, run 52357405215; na linha 0.1, verde em 28/12/2026) e validação da stack em Docker/Linux; E2E multi-navegador; política de **licença definida e publicada** (hoje inexistente); janela de bugfix sem regressão crítica; procedimento de upgrade testado.

## Fora das fases de vídeo (versões futuras, conforme briefing)

Músicas e fotos ficam explicitamente **depois** do ciclo de vídeo (não pertencem a v0.x/v1.0).

## Nota de honestidade

A versão nos `package.json` é **`0.2.0-beta.3`** (apresentada como "Nexora 0.2.0 Beta"), **entregue e publicada** como pré-release privada de **código-fonte** (commit `395915a` na `main`, tag `v0.2.0-beta.3`, [release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3) sem assets binários, editada para referir a imagem e o run; sem deploy). A CI passou em todos os trabalhos, incluído o build da imagem ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)), e a imagem foi publicada com autorização **apenas** no pacote privado `ghcr.io/abacaximoon/nexora-private` (run 52363117144). No repositório privado mantém-se a tag histórica `v0.2.0-beta.2`, sem pré-release, cuja CI passou em testes/integração e auditoria mas falhou no build da imagem (compilação web) e no cenário E2E 18 no Linux ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)). Ainda não há release pública. Registro histórico da linha anterior: em 28/12/2026 a `0.1.0` recebeu a tag `v0.1.0` e uma **imagem privada** no GHCR, sem release pública nem anúncio de estabilidade. Itens **Entregue** têm código + testes registrados onde a data é indicada (execuções locais de 28/12/2026 nas árvores 0.1/0.2.0-beta.1; resultados da beta.2 e beta.3 em `TASKS.md`); a subida real da stack em Docker/Linux e o upgrade com dados da 0.1 seguem pendentes — a cargo do usuário (o Compose da 0.2 já compila na CI e teve stack de teste no runner, mas nunca foi executado em ambiente real aqui).
