# TASKS.md — acompanhamento de implementação

## 0.2.0-beta.3 — correções da Beta 2

- **Escopo:** corrige a compilação da interface no estágio Docker (o setup de tipos do web precisa entrar no contexto de build; a imagem final continua só com os arquivos compilados) e impede que soltar o botão direito selecione uma obra antes da escolha no menu, inclusive no Linux. Não há nova migração em relação à Beta 2.
- **Versão:** `0.2.0-beta.3` sincronizada nos manifests, lockfile e Compose. A tag `v0.2.0-beta.2` é preservada, sem pré-release e sem imagem nova. Esta versão tem pré-release privada e imagem Docker privada; sem deploy; a regra de avaliação limpa está em `AGENTS.md`.

### Validação local — Beta 3

| Verificação | Resultado |
|---|---|
| Lint, typecheck e build | Saída 0, sem avisos de lint. O build da interface passa com os tipos de teste que o contexto Docker deve fornecer. Build web mantém o aviso de tamanho dos chunks. |
| Unitários e scripts | **362 passaram**, sem skips: shared 22, media 59, API 133, worker 11, web 100, scripts 37. |
| Integração real | **186 verificações, 0 falhas**, em PostgreSQL, Redis e FFmpeg dedicados, incluindo migração desde a inicial com dados, ausência de divergência com o schema e cobertura de acesso, pastas reservadas, uploads, movimentação e reprodução após transferência. |
| Navegador | **21/21** no Chromium, em dois perfis novos e separados (`8594` e `8595`): 19 cenários principais e 2 de configuração rápida. O cenário 18 agora confere que o clique direito não seleciona a obra. Sem exceções de página no console. |
| Contexto Docker | O teste de `.dockerignore` simula a transferência de contexto e o `tsc`; não substitui o build real da imagem na CI. |
| CI no GitHub | [Run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215) concluída com sucesso: lint/tipos/testes/integração, E2E, build da imagem sem publicação e auditoria. |

**Limites:** Docker e WSL continuam indisponíveis neste host; o build real da imagem foi validado pela CI, mas não houve execução local da stack nem teste de atualização em Docker/Dockge com dados reais. Arquivo de 50 GB, Firefox, Safari e dispositivo físico não foram testados. Movimentação lógica preserva os arquivos nos caminhos físicos; ordem dos cartões é local e seleção abrange a página atual. Áudio externo não é reproduzido.

### Publicação da Beta 3

- Commit `395915afedacfa6fdc2c2a1338df3ad3a53f5647` enviado para `main` no repositório privado.
- Tag anotada `v0.2.0-beta.3` e [pré-release privada](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets, atualizada para incluir a imagem Docker privada. A tag `v0.2.0-beta.2` foi preservada.
- **Imagem privada:** `ghcr.io/abacaximoon/nexora-private:v0.2.0-beta.3` e `:latest`, no pacote privado novo `nexora-private`; o pacote público antigo `ghcr.io/abacaximoon/nexora` não foi alterado. O [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144) construiu e verificou a imagem (camadas, smoke, FFmpeg/Prisma, stack real com health `ok`/versão exata/SPA), publicou as duas tags e confirmou o pacote privado e a leitura anônima negada.
- **Workflow:** `.github/workflows/publish-ghcr-current.yml`, manual, restrito a `main`, repositório privado, confirmação explícita, tag SemVer a partir de v0.2.0 com CI verde e versão igual ao `package.json`; workflows históricos v0.1.0 preservados.
- **Atualização pelo Docker:** com a imagem privada e um Compose apontando para a tag `:latest` (API e worker), o Update do Dockge puxa a imagem e recria a stack sem baixar código. O Compose oficial da tag continua disponível para build local. O servidor não foi alterado por este host; migração real 0.1→0.2 em Docker/Dockge permanece não testada.

### Avaliação limpa — criada depois dos testes

- **Endereço:** [http://127.0.0.3:8587/setup](http://127.0.0.3:8587/setup), perfil `avaliacao-beta3-01`, instalação `nexora-avaliacao-beta3-01` fora de Temp. O navegador abriu `/`, redirecionou para `/setup` e exibiu “Boas-vindas ao Nexora”, sem concluir o assistente.
- **Na entrega:** API `0.2.0-beta.3`, saúde `ok`, worker pronto e `needsSetup: true`. Leitura somente no banco confirmou zero usuários, sessões, preferências, configurações, locais, bibliotecas, obras, arquivos, uploads, entradas da Inbox e histórico. Nenhuma mídia ou upload no disco. Os 138 arquivos compilados conferem com a cópia validada. Logs sem erros.
- **Retomar no PowerShell**, na pasta da instalação: `& .\.tmp\tools\node-v24.23.0-win-x64\node.exe .\scripts\local-beta.mjs start --name avaliacao-beta3-01`. Troque `start` por `status`, `restart` ou `stop` para gerenciar o mesmo perfil. Os dados ficam em `.tmp\profiles\avaliacao-beta3-01`; não limpar `.tmp`. Não há inicialização automática ao reiniciar o Windows.
- A avaliação anterior da Beta 2 foi parada com os dados preservados; a Beta 1 continuou intocada na porta `8585`. Perfis E2E e serviços de integração foram encerrados.

## Histórico — 0.2.0-beta.2 (envio direto e organização local)

- **Diagnóstico:** sem destino, a API escolhia `inbox`; mesmo com destino, o worker exigia `autoOrganize` e identificação com confiança mínima de 80%. Isso podia manter a biblioteca vazia após uploads válidos.
- **Implementado:** importação automática (cartão → biblioteca aberta → padrão pessoal → Não classificados), painel flutuante, pastas, retomada, revisão manual, tratamento de duplicatas por conteúdo na biblioteca, movimentação e edição em lote nas duas interfaces. Nenhum reprocessamento das pendências da Beta 1.
- **Proteção:** a biblioteca de sistema só é criada ao configurar o servidor ou ao atualizar uma instalação já configurada. Suas pastas e as pastas gerenciadas não podem ser cadastradas como novos locais de armazenamento, nem por aliases verificados no cadastro. A biblioteca é compartilhada pelos papéis com acesso de envio; não é uma pasta privada por pessoa.
- **Ambiente:** backup local do código-base `6a4c680`. Versão enviada como tag `v0.2.0-beta.2` no repositório privado, sem pré-release, imagem ou deploy. A [CI 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190) passou em testes/integração e auditoria, mas falhou no build da imagem (contexto Docker sem o setup de tipos do web) e no cenário 18 do E2E no Linux (menu de contexto selecionava a obra com o botão direito). Correções e validação local estão registradas na Beta 3. A regra de avaliação limpa está em `AGENTS.md`.

### Validação local — 28/12/2026

| Verificação | Resultado na árvore integrada |
|---|---|
| Versão, lint, typecheck, build | `0.2.0-beta.2` sincronizada; saída 0 em todas as etapas, sem avisos de lint. Build web com aviso de tamanho: principal 847,87 kB e HLS 597,45 kB antes de gzip. |
| Unitários e scripts | **352 passaram**, sem skips: shared 22, media 59, API 133, worker 11, web 94, scripts 33. FFmpeg e FFprobe disponíveis. |
| Integração | **186 verificações, 0 falhas**, com PostgreSQL, Redis e FFmpeg em ambiente dedicado. Migração de uma base de teste com dados desde a migração inicial, sem divergência de schema. Inclui acesso, bloqueio das pastas reservadas, interrupção e retomada, rescan, progresso e reprodução após transferência. Não foi usado o banco pessoal. |
| Navegador | **21/21 em duas execuções**, a segunda após as correções de armazenamento e launcher. Chromium, 19 cenários principais e 2 de configuração rápida em perfis novos e distintos (`8592` e `8593`). Capturas em desktop e celular emulado, teclado, drag-and-drop, painel, falha de rede, retomada, organização, player e permissões. Sem exceções de página; registros de 401 antes da autenticação e da desconexão provocada no teste. |
| Upload em múltiplos blocos | Repetição adicional do cenário de configuração rápida em outro perfil, com MP4 sintético maior que o bloco de 64 MiB. Três envios automáticos (fora do cartão, sobre o cartão e pelo seletor), 84.074.532 bytes cada, todos completos no banco e em disco, com três checksums distintos. |
| Reinício | Perfil descartável com ferramentas locais: antes e depois, 1 usuário, 1 biblioteca, 5 obras, 5 arquivos, 6 envios e `needsSetup: false`. |
| Contratos | Conferidos em `/api/openapi.json` os métodos de movimentação, edição em lote, exclusão de biblioteca e preferências. |

**Limites:** Docker e WSL ausentes; não houve build ou execução de contêineres nem CI externa. Não foram testados arquivo de 50 GB, Firefox, Safari nem dispositivo físico. A movimentação altera o catálogo, não o caminho físico. A ordem dos cartões fica no navegador e a seleção abrange a página atual. Áudio externo identificado pelo scan não é reproduzido. O bloqueio de alias no cadastro não detecta bind mounts nem redirecionamento posterior por alguém com acesso ao disco.

### Avaliação limpa — criada depois dos testes

- **Endereço:** [http://127.0.0.2:8586/setup](http://127.0.0.2:8586/setup), perfil `avaliacao-beta2-01`. Acesso somente local. O navegador abriu a partir de `/`, redirecionou para `/setup` e exibiu “Boas-vindas ao Nexora”. Nenhuma ação no assistente. A leitura de `/api/setup/status` retornou 200; `/api/auth/me` retornou 401, como esperado sem sessão.
- **Na entrega:** API `0.2.0-beta.2`, saúde `ok`, worker pronto e `needsSetup: true`. Consulta somente leitura confirmou zero usuários, sessões, preferências, configurações do servidor, locais de armazenamento, bibliotecas, obras, arquivos, uploads, entradas da Inbox e histórico. Nenhum arquivo de mídia ou upload no disco. A aplicação inicializa seus papéis e permissões internos, não contas. Não classificados ainda não foi criada.
- **Instalação:** pasta `nexora-avaliacao-beta2-01`, irmã do repositório, fora de Temp. Os 138 arquivos compilados conferem com a cópia validada. Ferramentas portáteis em `.tmp\tools` e dados em `.tmp\profiles\avaliacao-beta2-01` dentro da instalação. **Não limpar `.tmp`**. Não há inicialização automática ao reiniciar o Windows.
- **Retomar no PowerShell**, a partir da pasta da instalação: `& .\.tmp\tools\node-v24.23.0-win-x64\node.exe .\scripts\local-beta.mjs start --name avaliacao-beta2-01`. Para consultar, reiniciar ou parar o mesmo perfil, trocar `start` por `status`, `restart` ou `stop`.
- Perfis E2E e serviços de integração encerrados. A Beta 1 permaneceu na porta `8585`; ela não foi reconfigurada, usada como banco de testes nem substituída.

## Histórico anterior

Consolidado do repositório (pré-v1.0, árvore **`0.2.0-beta.1`**). **Resultados da coluna "Registrado" são das execuções reais de 28/12/2026 no host Windows de desenvolvimento (Node 24.23.0, PostgreSQL 17.6, Redis 8.12.2, FFmpeg/FFprobe 9.1).** A sessão de documentação não reexecutou as suítes (sem Node no ambiente do documentador); os números vêm do registro do desenvolvimento daquela data e foram conferidos contra o código (arquivos, migrações, spec de E2E e contagens de testes onde possível). A fase 0.2 é **desenvolvimento local privado**: sem push, sem CI executada nesta árvore, sem publicação, sem execução em Docker. Linhas marcadas "(histórico 0.1)" registram eventos de 28/12/2026 da linha anterior, mantidos como referência datada.

Legenda: **Concluído** · **Parcial** · **Pendente** · **Bloqueado**

## 1. Resultados de teste registrados (28/12/2026, árvore 0.2.0-beta.1)

| Verificação | Resultado | Observação |
|---|---|---|
| `npm run lint` | **Saída 0 — 0 erros, 0 avisos** | os 2 avisos `react-hooks/exhaustive-deps` da linha 0.1 foram resolvidos |
| `npm run typecheck` | **Saída 0** | todos os workspaces |
| `npm run build` | **Saída 0** | build do web: `index` 817,87 kB (263,67 kB gzip) + CSS 75,78 kB; `hls.js` 597,45 kB carregado **só sob demanda**; aviso do Vite de chunk > 500 kB |
| Unitários (`npm test`) | **~218 passando + 1 skip** | por workspace: shared 17 (conferido no arquivo: 2+12 do `it.each`+2+1) · media 50 + 1 skip (`probe-safety` sem `FFMPEG_PATH`/`FFPROBE_PATH`; 51 com env) · api 78 · worker 1 · web 62 · scripts 10 (`node --test`: `version`, `check-image`, `check-ghcr-private`) |
| `npm run version:sync` | **Concluído** | versão única no `package.json` raiz replica em workspaces, lockfile e `compose.yaml`; `scripts/version.test.mjs` acusa divergência |
| Migrações | **Aditivas** | `20261230000000_ui_variant` e `20261231000000_default_accent_color` somam-se às 3 da 0.1; bancos 0.1.0 aplicam com `prisma migrate deploy` sem perda (o default novo de cor não reescreve linhas antigas) |
| Integração (`npm run test:integration`) | **154 verificações OK, 0 falhas** | PostgreSQL 17.6 + Redis 8.12.2 + FFmpeg 9.1 reais; inclui **upgrade desde a migração inicial com dados preexistentes** e `migrate diff` migrações×schema sem diferença; cobre `nextEpisode` (incl. travessia de temporadas e especiais) e preferências de interface |
| E2E (`npm run test:e2e`) | **11/11 em duas execuções completas** | Chromium, desktop + celular emulado; a segunda contra servidor **recriado do zero**; cobre setup pelo assistente, upload/edição/favoritos/lista, player/progresso/retomada/histórico, série + próximo episódio, Inbox (revisar/ignorar/restaurar), explorar/visão geral/jobs, scan, **as duas interfaces**, usuário comum/permissões e mobile sem rolagem horizontal; no console apenas o 401 esperado de `/api/auth/me` pré-login; evidências em `test-results/e2e/` (ignorada pelo git). Reexecutar exige servidor limpo |
| Auditoria de interface (0.2) | **Correções aplicadas e cobertas pelas suítes** | player (retry contínuo, legenda pós-retry, controles ocultos inertes, menu "Mais"/painel em telas estreitas, progresso serializado, próximo episódio sem baixar a série), uploads (polling em lote, central acompanhando até 500 envios em páginas de 100, aviso de rede, nunca preso em "Processando"), diálogos (não fecham em loading, scroll/z-index), acessibilidade (headings, "Mais" ativo, `aria-live`, área de clique), busca/"Voltar" na biblioteca com limite 200, `StaleNotice`, invalidação de cache específica, cards otimistas |
| Permissões | **Ajuste concluído** | Content Manager acessa gerenciamento de bibliotecas e armazenamento; catálogo atual é de **18 permissões** (as docs antigas citavam 19 — conferido contra o código, inclusive no tag `v0.1.0`) |
| `npm audit` (produção) | **Passa** (registro 28/12/2026) | 0 críticas em `--omit=dev --audit-level=critical` |
| `npm audit` (completo) | **Alertas conhecidos** | 2 críticas apenas em dev/ferramentas (cadeia Vitest), 6 altas, 4 moderadas (Prisma CLI/BullMQ); o job `audit` da CI bloqueia só críticas de produção |
| Workflows de CI | **Pendente nesta árvore** | `ci.yml` atualizado (valida o `compose.yaml` único, build sem push); a árvore 0.2 **não foi enviada ao GitHub**, logo não rodou na CI. Histórico 0.1: run 52238077854 verde em 28/12/2026 (commit `5dac6e1`, tag `v0.1.0`) |
| Publicação GHCR | **Nenhuma nesta fase** | Histórico 0.1 (28/12/2026, privados): `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` (run 52238662305) e `ghcr.io/abacaximoon/nexora:v0.1.0` (run 52241584341) — ver §7. Nada da 0.2 foi publicado; publicação futura exige autorização explícita |
| Docker/Linux (execução real) | **Não executado** | `docker build`/`docker compose up`/`config` **não rodaram** para o `compose.yaml` único e o Dockerfile consolidado da 0.2; tamanho real da imagem desconhecido; o host de desenvolvimento não tem Docker. Build validado na CI só existe para a linha 0.1 (arquivos antigos) |
| Persistência pós-reinício | **Confirmada na linha 0.1** (28/12/2026) | health `ok`, login, acervo e histórico mantidos após parar/subir API e worker; na 0.2 a retomada é exercitada pelo E2E 3/4 e pela recriação do servidor na segunda execução |

## 2. O que NÃO foi executado/validado (limites honestos desta fase)

- **Docker**: build da imagem, `docker compose up`, validação do `compose.yaml`, healthchecks em runtime, PUID/PGID, SIGTERM, montagens `:ro` e tamanho real da imagem.
- **Publicação**: nenhum push/CI/tag/imagem/release da 0.2.0-beta.1 (restrição da fase: local privado).
- **Dispositivos e navegadores**: teste em aparelho real/iOS; Safari/Firefox; leitor de tela; zoom de 200%.
- **E2E**: fluxo do **Content Manager** (correção de permissão validada em testes menores, sem cenário E2E próprio); no assistente, o **modo rápido conduzido até o fim** (o setup ocorre 1× por servidor limpo) e a escolha "reduzir animações" dentro do assistente.
- **Backend com app aberto no Windows**: `prisma generate` falha com EPERM se API/worker estiverem rodando — editar backend exige parar os processos (prática registrada, não bug do produto).

## 3. Fases (nomes conforme ROADMAP.md)

### v0.1.0 — Fundação — Concluído (ressalva: Docker/Linux)

Monorepo/workspaces/tsconfig; schema + migrações; setup atômico; auth completa; RBAC + `LibraryAccess`; armazenamento com status/`filesystemId`; `config` validado; `generate-env`; design system base. (Na época, assistente de 12 etapas e 4 arquivos de compose — substituídos na 0.2.)

### v0.2.0 — Biblioteca funcional — Concluído (ressalva: Docker/Linux)

Identificação + FFprobe; importação atômica; scan idempotente; catálogo (home, busca trigram, detalhe); Direct Play com Range; player customizado; progresso/histórico/favoritos/lista; admin essencial. Aceitações reexecutadas na 0.2.0-beta.1: integração 154/154 e E2E 11/11 (duas execuções).

### 0.2.0-beta.1 — linha atual (28/12/2026, não publicada) — Concluído em dev local

Duas interfaces (Beta + Minimalista) com seleção por usuário/padrão do servidor; assistente de instalação novo (rápido 4 / avançado 11 etapas, rascunho sem senha); `nextEpisode` no backend; preferências `uiVariant`/`accentColor`/`reduceMotion`; apresentação BETA com aviso de desenvolvimento; auditoria de UI/fluxos corrigida; Docker consolidado (um compose, build local, `NEXORA_DATA_PATH`); migrações `ui_variant` e `default_accent_color`. **Pendente:** validação Docker real desta configuração e execução da CI (sem push nesta fase).

### v0.3.0 — Upload avançado — Parcial

Concluído: tus retomável (64 MiB, pausar/continuar/cancelar/reprocessar), central de transferências com polling em lote (acompanha até 500 envios), Inbox completa com preview/reprocessar/commit/ignorar/restaurar e flags `canEdit/canDecide/canRestore`, organização automática, duplicata por checksum.

| Item | Status |
|---|---|
| Duplicados por fingerprint (hash parcial) + UI de conflitos | Pendente (só checksum exato) |
| Retomar após F5 sem reselecionar o arquivo | Parcial (estado tus no servidor persiste; `File` não) |
| Editor em massa | Pendente |
| Limite de velocidade de upload | Pendente |
| Envio de pasta inteira pelo diálogo do SO | Pendente (não coberto pelo E2E) |

### v0.4.0 — Organização e metadados — Parcial

Concluído adiantado: identificação automática, edição manual de metadados com `lockedFields`, correção de episódio, dados técnicos via FFprobe, scan preservando decisão do usuário. **Pendente (e declarado como tal no assistente):** provedores TMDB/AniList, geração de pôsteres/miniaturas, busca de correspondência na UI, coleções, gestão de múltiplas versões, animes avançados, lixeira de obras.

### v0.5.0 — Player avançado — Parcial

Concluído: player Direct Play com legendas SRT/VTT, velocidade, PiP, atalhos, próximo episódio via `nextEpisode` do backend, retomada, painel técnico, retry de stream. Pendente: troca de faixas de áudio incorporadas, capítulos na UI (dados já armazenados/expostos), ASS/SSA.

### v0.6.0 — Transcodificação — Pendente

Transcodificação/remux/HLS real, aceleração por hardware (detecção de GPU devolve "não implementada"), fallback para MKV/HEVC. O assistente avançado informa que a etapa não está disponível. Job types `TRANSCODE`/`METADATA`/`THUMBNAIL`/`SUBTITLE` existem no enum; o worker os rejeita como não suportados. `hls.js` já está no frontend, carregado sob demanda.

### v0.7.0 — Administração completa — Parcial

Concluído: visão geral real, usuários/papéis/permissões com anti-escalada, sessões/revogação, armazenamento, auditoria, jobs com retry/cancel e **Aparência com padrão de interface do servidor** (`settings.manage`). Pendente: controle parental/PIN, 2FA, backup/restauração, diagnósticos ampliados.

### v0.8.0 — Recursos compartilhados — Pendente

Together/salas, WebSocket (polling atual), chat, downloads/offline, service worker PWA, notificações, integrações, API de plugins.

### v0.9.0 — Estabilização — Parcial

Concluído: suítes reais na árvore 0.2 (unit ~218+1 skip, integração 154, E2E 11/11 em duas execuções), lint 0/0, typecheck/build limpos, teste de sincronia de versão. Pendente: **validar Docker/Linux em execução real**, CI nesta árvore (sem push na fase atual), acessibilidade/teclado além do E2E, multi-navegador, aparelho real, upgrade testado sobre instalação Docker 0.1→0.2 (procedimento documentado, não executado).

### v1.0.0 — Primeira versão estável — Pendente

Apps nativos/TV, semver pleno com releases públicas, multi-instância, endurecimento, **licença definida** (ainda inexistente). Publicações históricas privadas de 28/12/2026 referem-se à `v0.1.0` (§7).

## 4. Funcionalidades — inventário

### Concluídas (implementadas e com testes registrados)

Setup atômico com **assistente novo (rápido 4 / avançado 11 etapas, rascunho retomável sem senha, resumo editável)** · **duas interfaces completas (Beta e Minimalista) na mesma API** com lazy loading do bundle Beta · login/sessões/RBAC/LibraryAccess · preferências por usuário (`uiVariant`/`uiVariantOverride`/`accentColor`/`reduceMotion`) + padrão do servidor (Administração → Aparência) · bibliotecas multi-diretório · armazenamento com status/deduplicação de filesystem · upload tus retomável com polling em lote e aviso de falha de rede · central de transferências · Caixa de Entrada (preview/edição/reprocessar/commit/ignorar/restaurar) · importação automática · scan de bibliotecas · identificação por nome + FFprobe · Direct Play com HTTP Range · legendas externas SRT/VTT · progresso serializado/histórico/favoritos/lista · Início/busca (limite 200)/detalhe · player customizado com retry e `nextEpisode` · administração (visão geral, bibliotecas, armazenamento, usuários/papéis, sessões, logs, jobs, aparências) · health/Swagger/auditoria · `versionName` + selo/aviso de beta na UI · UI responsiva (E2E desktop + celular emulado) · lint/typecheck/build limpos · version:sync testado · persistência pós-reinício (linha 0.1).

### Parciais

- Duplicidade (só checksum exato).
- Retomada após reload (reseleção de arquivo necessária).
- Fallback visual de capas (sem geração/provedores).
- PWA (só manifest), HLS (só `hls.js` sob demanda no player), metadados (só nome+probe; assistente declara pendências).
- Player: sem faixas de áudio incorporadas/capítulos na UI.
- E2E: 11 cenários verdes em duas execuções, mas só Chromium; sem Content Manager, MKV, seleção de pasta pelo SO, pausar-upload na UI, Guest/Kids.
- Docker: configuração consolidada e documentada, porém **nunca executada nesta versão**.

### Pendentes/bloqueadas

Transcodificação/remux/HLS real · aceleração por hardware · artes geradas · TMDB/AniList · animes avançados · coleções/avaliações · Together/WebSocket/chat · downloads/offline/SW · controle parental/PIN · 2FA · backup/restauração · lixeira de obras · editor em massa · duplicados por fingerprint · limite de velocidade de upload · notificações · integrações/plugins · apps nativos/TV. **Bloqueado por decisão de fase:** validação Docker real e execução de CI/publicação da 0.2 — o host de desenvolvimento não tem Docker e a fase é local privada; publicar exige autorização do dono. Músicas/fotos ficam para versões futuras (depois do vídeo).

## 5. Limitações vigentes

- API em instância única (travas de upload/Inbox em memória).
- `TRUST_PROXY` errado degrada limites/IPs (ver SECURITY.md); Swagger público; setup exposto na rede até conclusão.
- MKV/HEVC podem não tocar sem transcodificação; sem troca de áudio incorporado/capítulos no player; metadados externos não implementados (o assistente informa).
- `.trash` de uploads ignorados nunca é limpo automaticamente; sem limite de velocidade de upload.
- `npm audit` completo acusa alertas conhecidos em dev/ferramentas (2 críticos, 6 altos, 4 moderados); produção sem críticas (registro 28/12/2026).
- Build web gera chunk principal grande (~818 kB; aviso do Vite) — `hls.js` vai separado e sob demanda.
- A configuração Docker da 0.2 nunca foi construída/subida; tamanho e comportamento reais da imagem são desconhecidos até validar.
- Licença não definida; repositório privado; nada da 0.2 foi publicado. Referências históricas de GHCR (§7) **não** são o caminho de instalação da 0.2 — a imagem é compilada localmente.

## 6. Docker/Compose: comparação e upgrade 0.1 → 0.2

| Aspecto | Linha 0.1 (histórico, arquivos removidos) | Atual 0.2.0-beta.1 |
|---|---|---|
| Arquivos | 4 compose (~400 linhas somadas: `docker-compose.yml` 124, `docker-compose.dev.yml` 13, `docker-compose.hd.yml` 140, `docker-compose.download.yml` 123) + `Dockerfile.download` | **1 `compose.yaml` (140 linhas)** + Dockerfile único em `infrastructure/docker/` |
| Obtenção da imagem | `NEXORA_IMAGE`/GHCR privado como via de distribuição de teste | **Build local** `nexora:0.2.0-beta.1` (`pull_policy: build`); worker reutiliza a mesma imagem; nenhum registro necessário |
| Dados | volumes nomeados por pasta (`uploads`, `backups`…) + `NEXORA_MEDIA_PATH`/`/HD/nexora` | um `NEXORA_DATA_PATH` (padrão `./data`) com `media`/`uploads`/`cache`/`transcode`/`backups` criados automaticamente; `config`, `postgres-data`, `redis-data` permanecem volumes nomeados |
| Variáveis obrigatórias | além das senhas, caminhos/imagens | só `POSTGRES_PASSWORD` e `REDIS_PASSWORD` |
| Portas | 8585 publicada | igual; PostgreSQL/Redis apenas na rede interna |

**Upgrade de uma instalação 0.1.0 (procedimento documentado em docs/DOCKER.md, ainda não executado em Docker real):** o banco migra sozinho (`prisma migrate deploy` no entrypoint da API); mídia em `./media` ou `/HD/nexora/media` deve ser apontada em `NEXORA_DATA_PATH/media`; **uploads/backups que estavam em volumes nomeados precisam ser copiados para `NEXORA_DATA_PATH/uploads` com a stack parada e backup do banco feito antes**.

**Ponto de restauração local:** tag `pre-0.2.0` (= commit `73cc7fc`, "ponto local antes da 0.2.0-beta.1") e o zip `nexora-pre-0.2.0.zip` na pasta pai do projeto; `git checkout pre-0.2.0` reverte a árvore se necessário. **Não apagar volumes nem banco** ao voltar.

## 7. Registro histórico de distribuição (linha 0.1 — 28/12/2026, privado)

Mantido como referência datada; **não se aplica à instalação da 0.2** (compose local único, sem GHCR):

- Push do `main` (`5dac6e1`, tag `v0.1.0`) em `Abacaximoon/nexora-0.1`; CI run 52238077854 verde (quality com integração, e2e, docker sem push, audit); `publish-ghcr.yml` run 52238662305 publicou `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` como **pacote privado** (digest `sha256:fbce3692…26644a0`; repo e pacote PRIVATE, leitura anônima negada na verificação pós-push).
- CI do commit `d1c7b8a` (run 52241577044) verde nos quatro trabalhos; `publish-download-image.yml` (run 52241584341) criou `ghcr.io/abacaximoon/nexora:v0.1.0` (privado após o envio, digest `sha256:e452ed46…15c4aa1`), com inspeção de camadas e teste da stack no runner Linux. Pendências da época (tornar `nexora` público, teste no Dockge) ficaram **sem efeito prático** com a consolidação 0.2: a instalação deixou de depender de registro e os workflows de publicação permanecem manuais e travados na tag `v0.1.0`.
- Em nenhum momento houve release pública, anúncio de estabilidade ou licença.

## 8. Observações do repositório (sessão de documentação 28/12/2026)

1. **Correções de consistência aplicadas nesta revisão:** contagem de permissões era "19" nas docs — o catálogo atual (e o do tag `v0.1.0`) tem **18** códigos; `docs/API.md` citava `VALIDATION_FAILED`, código inexistente — o pipe real lança `VALIDATION_ERROR`; números de suítes desatualizados (166/137/10-10 → 218/154/11-11) substituídos pelos registros da reexecução 0.2, com os antigos mantidos como histórico datado.
2. **Pendência menor conhecida:** a regex `EXTENSION` de `packages/shared/src/media-name.ts` não remove `.ssa` ao interpretar nomes (a extensão consta de `SUBTITLE_EXTENSIONS`); não afeta vídeos.
3. **Edições concorrentes:** README, CHANGELOG, SECURITY, DEVELOPMENT (tabelas de env/Docker), `docs/API.md`, `docs/DOCKER.md` e `docs/LICENSES.md` receberam edições parciais das sessões de backend/infra; esta revisão completou a coerência entre arquivos. `compose.yaml` ainda não estava versionado (arquivo novo, untracked) — os demais docs refletem a árvore observada ao final.
4. **Nada foi commitado/publicado por esta sessão de documentação** (por restrição da fase e por regra do projeto).

## 9. Próximos passos (sem prazos)

1. Executar a stack 0.2 em Docker real (build, subida, healthchecks, PUID/PGID, `:ro`, hardlink cross-volume) — hoje **bloqueada** pela ausência de Docker no host; a cargo do usuário quando houver ambiente.
2. Validar o upgrade 0.1→0.2 sobre uma instalação Docker real (cópia de volumes → `NEXORA_DATA_PATH`).
3. Decidir se/quando a árvore 0.2 será enviada ao GitHub (push + CI) e se a publicação futura (só com autorização) substitui os workflows travados em `v0.1.0`.
4. Cobrir no E2E: Content Manager, modo rápido até a conclusão, "reduzir animações" pelo assistente, MKV no navegador, seleção de pasta, pausar/retomar na UI.
5. Acessibilidade além do E2E (leitor de tela, zoom 200%), multi-navegador e aparelho real.
6. Avaliar redução do chunk principal do web (aviso do Vite > 500 kB).
7. Decidir licença com o mantenedor (repositório segue privado; sem licença, nada é redistribuível).
8. Avançar v0.3 residual (editor em massa, rate limit de upload, fingerprint) ou priorizar v0.4 — decisão do dono.
