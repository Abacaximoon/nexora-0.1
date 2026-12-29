# TASKS.md — acompanhamento de implementação

## 0.2.5 — Miniaturas reais, interfaces unificadas (Beta = Minimalista) e "Pular configuração" (teste)

- **Escopo:** gerar **artes reais a partir do próprio vídeo** (FFmpeg), adicionar o **"Pular configuração (modo de teste)"** no assistente e unificar a interface: desde a rodada de avaliação 07, **Beta e Minimalista são idênticas** — ambas usam o `MinimalHome`, o shell e o CSS da Minimalista (**desenho da Beta 3**: menu lateral fixável, painel de boas-vindas "Olá", busca e destaques rotativos); o seletor mostra **a mesma descrição e prévia**, mudando só nome/marcação; `uiVariant` `MINIMAL|BETA` continua persistido por conta e no padrão do servidor, mas o `data-ui` é sempre `minimal`. O catálogo editorial da Beta e a fonte **Bricolage Grotesque foram removidos** do projeto (ver histórico de estágios no bullet "Interface"). Worker com job `THUMBNAIL` (prioridade baixa no BullMQ para não atrasar envios/scans): quadro pseudoaleatório **determinístico** entre 15% e 80% da duração (seed por item; fallback 5 s; uma nova tentativa em 0 s se a extração no tempo escolhido falhar), sempre via `execFile` sem shell com `-protocol_whitelist file`. Presets: still do episódio 640×360; fundo 1280×720 e pôster 480×720 da obra (mesmo quadro; pôster é recorte central 2:3). Episódio também gera capa/fundo da série se faltarem; arte externa (`remoteUrl`) nunca é substituída. Enfileiramento: upload importado, commit da Caixa de Entrada, arquivo novo/alterado no **Escanear** e backfill do acervo já indexado no Escanear (que recria imagens apagadas do cache e capa/fundo de série ausentes); falha real de extração (FAILED com `result.failed` nas últimas 24 h) suspende o backfill automático por 24 h; mudança de conteúdo sempre reenfileira; "Repetir" do admin funciona; falha sem nada gerado vira job `FAILED` com `result`. Config `NEXORA_CACHE_DIR` (padrão `data/cache` em dev; `/cache` no Docker via compose/Dockerfile; `entrypoint.sh` faz `chown -R /cache`); arquivos em `<cache>/thumbnails/<uuid>.jpg`; limpeza horária remove órfãs próprias com mais de 1 h. Rota autenticada `GET|HEAD /api/artwork/:id` (`library.view`, visibilidade por biblioteca, só JPEG local no padrão estrito `thumbnails/<uuid>.jpg`, `Cache-Control: private, max-age=604800, immutable`, 404 sem vazar caminhos); `posterUrl`/`backdropUrl`/`stillUrl` passaram a apontar para ela quando há arte. **Sem migração nova** (reusa `Artwork`/`JobType.THUMBNAIL`; `migrate diff` sem diferença).
- **"Pular configuração (modo de teste)" — só para desenvolvimento/testes:** config `NEXORA_SETUP_SKIP` (bool estrito; valor inválido falha a configuração) com padrão **`true` fora de produção** e **`false` em produção** (Dockerfile `NODE_ENV=production`; Compose repassa `${NEXORA_SETUP_SKIP:-false}`; `.env.example` só comentada, com aviso "Nunca habilite em servidor exposto"); o lançador local (`local-beta-lib.mjs`, perfis loopback) e o `integration.mjs` ligam explicitamente; o E2E roda em produção sem a variável. API: `GET /api/setup/status` devolve **`skipAvailable`** (true só com setup pendente + modo ativo) e **`POST /api/setup/skip`** (sem corpo; público durante o setup, mesmo rate limit 20/10 min e `Origin` do guard) responde **201** `{user, credentials:{email, password}}` + cookie, criando sob a **mesma trava `pg_advisory_xact_lock('nexora.setup')`** o admin **"Administrador de testes"** (`admin@nexora.local`; senha aleatória de ~28 caracteres exibida **uma única vez**, só hash argon2 no banco, nunca em log/auditoria), settings padrão (`setup.completed` com `skipped: true`, sem variante de UI → Minimalista), a biblioteca de sistema **Não classificados** + `.nexora-unclassified` no primeiro local/raiz gravável (cadastra local se preciso), sessão e auditoria **`setup.skipped`**. Erros: 403 `SETUP_SKIP_DISABLED` / 409 `SETUP_ALREADY_COMPLETED` (inclusive após setup normal) / 429; dois cliques simultâneos → um 201 e um 409; se a resposta se perder, o setup fica com senha que ninguém viu (em teste: criar outro perfil). UI: bloco "Modo de teste" (painel tracejado, ícone de frasco) na boas-vindas só com `skipAvailable && needsSetup` (retrocompatível); tela **"Conta de teste criada"** com "E-mail de teste"/"Senha de teste" somente leitura + "Copiar e-mail"/"Copiar senha" (sem clipboard, seleciona para cópia manual), aviso "Guarde estes dados: a senha não será mostrada novamente." e "Entrar no Nexora"; **nenhuma credencial em `localStorage`/`sessionStorage`/URL**; trava `setupHoldKey`/`useSetupHold` (`guards.tsx`/`features/auth/session.ts`) segura o assistente na tela para o usuário ver a senha; 403/409/429 aparecem no bloco sem quebrar o assistente. Contratos: `SetupSkipResponse` (`packages/shared/src/types.ts`), `SetupStatus.skipAvailable?` (`apps/web/src/lib/types.ts`).
- **Interface (estado final — rodada de avaliação 07): Beta e Minimalista são IDÊNTICAS.** Ambas renderizam o **desenho da Beta 3** por `features/minimal/*` (`MinimalHome` — painel "Olá, {nome}", faixa **"Destaques"** rotativa pausável e primeiro acesso (`FirstRun`) —, `MinimalShell` com menu lateral **fixável** "Fixar menu aberto"/"Desafixar menu" e **"Buscar no acervo"**, `styles/minimal.css`): o `HomeRoute` re-exporta direto o `MinimalHome` (sem `lazy()`), e `usePreferences` grava **sempre `data-ui='minimal'`** no `<html>` — inclusive para quem escolheu Beta. O `VariantPicker` mantém os dois cartões com **descrição e prévia idênticas** ("Menu lateral, destaque rotativo, brilho suave e cantos amplos."); muda só **nome e opção marcada**. As preferências `uiVariant`/`uiVariantOverride` (conta) e o padrão do servidor (`GET/PATCH /api/admin/settings/ui`) **continuam persistidos e funcionais** (o E2E confere), apenas sem diferença visual hoje. **Removidos na rodada 07:** `features/beta/*` (catálogo editorial "Acervo de"/"Na capa"/"Na fila"), `styles/beta.css`, os tokens `[data-ui='beta']` e a fonte **Bricolage Grotesque** (desinstalada; `docs/LICENSES.md` volta a listar só Inter e Manrope). Histórico de estágios do ciclo 0.2.5 — todos **fora do estado atual**: "sala de projeção" (`Newsreader`) → unificação Beta=Minimalista clássica → Minimalista Beta 3 + Beta catálogo editorial (Bricolage) → "sala de cinema editorial" (`Italiana`/`Cormorant`, depois desinstaladas) → catálogo editorial só na Beta (rodada 06, estado da avaliação 04, confirmado na 06 por 41/41 arquivos compilados idênticos) → **Beta = Minimalista (atual, rodada 07)**. **Mantidos** da 0.2.5: seletor de Aparência com `uiVariant`/`uiVariantOverride`/`data-ui` e padrão do servidor, **refetch limitado enquanto faltam artes** (2,5 s; até 8/12 tentativas), **resumo dos jobs de miniatura** ("N imagens geradas", "N sem imagem"), a `EpisodeList`/`Artwork` mostrando a `stillUrl` real com fallback de inicial em gradiente, e `hueFrom` em `features/libraries/logic.ts`.
- **Versão:** `0.2.5` sincronizada no `package.json` raiz, workspaces, lockfile e `compose.yaml` (`versionName` "Nexora 0.2.5"). **Publicação autorizada pelo dono:** em 29/12/2026 o código da 0.2.5 foi enviado ao GitHub e lançado como release pública ([v0.2.5](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.5), tag = `ba0e9ac`), com **CI verde no envio** (run [52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f`) **e imagem Docker publicada no GHCR público do projeto** (`ghcr.io/abacaximoon/nexora:v0.2.5` e `:latest`, mesmo digest `sha256:5a4334…b34df`, linux/amd64, versão 0.2.5 na imagem; workflow manual autorizado — [run 52443560893](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52443560893), `main` em `6518528`: build, inspeção de camadas, smoke e stack isolada API/worker/SPA no runner; leitura anônima confirmada), sem deploy. As seções beta.1/2/3 abaixo permanecem como histórico datado. A regra de avaliação limpa está em `AGENTS.md`.

### Validação local — 0.2.5 (28/12/2026, árvore final)

| Verificação | Resultado |
|---|---|
| Lint, typecheck, build, diff e versão | `npm run lint`: **0 erros / 0 avisos**; `npm run typecheck`: saída 0; `npm run build`: saída 0; **diff e `node scripts/version.mjs --check` OK** (`0.2.5`). Vite mantém aviso de chunk > 500 kB; o build da avaliação 07 serve `index-DcOnlUmb.js` (sem tamanho reafixado nesta rodada; registros datados anteriores ficam acima das seções de histórico). Com a remoção do catálogo editorial, não há mais chunk sob demanda da Beta — um único bundle de interface. |
| Unitários e scripts | **473 passando** (com `FFMPEG_PATH`/`FFPROBE_PATH` definidos) — a web encolheu com a remoção da suíte do catálogo editorial (`features/beta/*`); `features/minimal/minimal.test.tsx` cobre o desenho atual (menu fixável, "Olá", destaques rotativos, primeiro acesso) e `features/ui/VariantPicker.test.tsx` a **identidade das prévias/descrições** e o `data-ui='minimal'` fixo. *(Demais áreas mantêm os registros anteriores.)* |
| Integração real | **Registro da execução anterior (28/12/2026): 221 verificações OK, 0 falhas** (PostgreSQL/Redis/FFmpeg reais, instâncias isoladas) — JPEGs via `/api/artwork`, ACL 401/404, HEAD, cache, quadro sorteado, miniaturas por episódio, recriação após limpar cache no Escanear, órfãos, upgrade sem divergência e as **17 checagens do skip**. **Não reexecutada nas rodadas seguintes** (unificações e restaurações de interface — backend de artes/skip inalterado em todas). |
| Navegador (E2E) | **19+2 nesta rodada: spec principal 19/19 e os 2 opt-in de configuração rápida verificados** (Chromium; servidores `127.0.0.1:8611`/`127.0.0.2:8612`; Node 24.23.0, FFmpeg 9.1) rodando **em produção, com o skip desligado** — o **cenário 1 exige que o botão "Pular configuração" NÃO apareça**; o **cenário 9** foi re-renomeado para **"Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor"**: confere que as duas opções renderizam **o mesmo desenho** (menu fixável, "Olá", destaques, busca) e que `uiVariant` por conta **e** o padrão do servidor **persistem** (só a marcação do seletor muda), nas larguras **360/768/1200/1440**. |
| Skip em navegador real (teste à parte) | **Conferido em teste:** perfil local novo com skip ligado; boas-vindas exibiu o botão; clique → **"Conta de teste criada"** com `admin@nexora.local` e **senha de 28 caracteres**; "Entrar no Nexora" → início logado; `GET /api/libraries` só com **"Não classificados"**; status final `needsSetup:false`/`skipAvailable:false`; login limpo com as credenciais geradas funcionou; sem erros de página/console. |
| Verificação visual | Comparação Beta × Minimalista em **36 capturas** nas larguras **360, 768, 1200 e 1440**: **32 idênticas** e **4 diferindo apenas pela opção marcada no seletor** — confirmando a unificação; catálogos **vazios simulados** (sem acervo real). As miniaturas reais do FFmpeg seguem vistas nas capturas de funcionalidade (início, biblioteca, série/episódios, filme): imagens 640×360, pôster 480×720, fundo 1280×720. *(Comparações de rodadas descartadas — "idênticas pixel a pixel" da unificação clássica, os dois visuais distintos das rodadas 04/06 e o "cinema editorial" da 05 — não são o estado atual.)* |

**Limites (reais):** **"Pular configuração" é apenas para desenvolvimento/testes** — desligado por padrão em produção/Docker; habilitar `NEXORA_SETUP_SKIP=true` num **servidor exposto permite que qualquer visitante crie um administrador** (nunca fazer isso fora de teste local). **A interface tem um único visual hoje:** **Beta e Minimalista são idênticas** (mesma `MinimalHome`, shell e CSS do desenho da Beta 3; mesma descrição/prévia no seletor; `data-ui` sempre `minimal`); as preferências `MINIMAL|BETA` persistem por conta e no servidor, mas **não produzem diferença visual** — o catálogo editorial e a fonte Bricolage Grotesque foram **removidos**, e todos os estágios anteriores do ciclo (projeção/`Newsreader`, unificação clássica, duas interfaces Beta 3+editorial, cinema editorial `Italiana`/`Cormorant`) estão **fora do estado atual**; como software pré-1.0, tudo pode mudar de novo. **A verificação visual desta rodada usou catálogos vazios simulados e vídeos sintéticos**, não um acervo real. Acervo já indexado **só ganha imagens após Escanear**; cache apagado **só é recriado pelo Escanear** (ou mudança de conteúdo); o pôster é **recorte central** do quadro 16:9 (pode cortar laterais); **HDR não testado**; **Docker/Compose real não executado em nenhum host** (na 0.2.5 enviada a CI apenas **builda** a imagem, sem publicar nem subir a stack); sem provedores externos de metadados (TMDB/AniList). **Nesta rodada a integração e o Docker não foram reexecutados** (registros anteriores datados em `TASKS.md`). Não testados também: Dockge real, Linux, Firefox/Safari, aparelho físico, leitor de tela, zoom 200% e acervos grandes.

### Avaliação limpa — criada depois das mudanças

- **Endereço (ambiente atual):** [http://127.0.0.11:8595/setup](http://127.0.0.11:8595/setup), perfil **`avaliacao-v025-07`**, instalação local dedicada `nexora-avaliacao-v025-07` (na pasta de trabalho do mantenedor, fora do repositório; cópia de runtime + ferramentas em `.tmp\tools`; web compilado `index-DcOnlUmb.js`). API na porta **8595**, PostgreSQL **61705**, Redis **61706** — host dedicado `127.0.0.11`.
- **Na entrega:** API `0.2.5`, `versionName` `Nexora 0.2.5`, saúde `ok`, `needsSetup: true` e **`skipAvailable: true`** com padrão de interface **`MINIMAL`** (o lançador local liga `NEXORA_SETUP_SKIP`; em produção/Docker viria `false`). Banco lido somente: **zero** usuários (`User`), bibliotecas (`Library`), obras (`MediaItem`) e sessões (`Session`) — idem preferências, configurações, locais, episódios, arquivos, uploads, Inbox, histórico, artes, jobs e auditoria; pastas `media`/`uploads`/`cache` vazias, **sem `.nexora-unclassified`**. **Chromium confirmou a boas-vindas e o botão do "Modo de teste" — NÃO clicado; nenhum seed ou administrador foi criado.** Interface da rodada: **Beta = Minimalista** (desenho da Beta 3 para as duas opções do seletor).
- **Retomar no PowerShell**, na pasta da instalação: `& .\.tmp\tools\node-v24.23.0-win-x64\node.exe .\scripts\local-beta.mjs start --name avaliacao-v025-07` (troque `start` por `status`/`restart`/`stop`). Dados em `.tmp\profiles\avaliacao-v025-07`; **não limpar `.tmp`**. Não há inicialização automática ao reiniciar o Windows.
- **Histórico de ambientes da 0.2.5:** `avaliacao-v025-06` (`../nexora-avaliacao-v025-06`, `127.0.0.10:8594`) **permanece preservado** (não o declaramos parado; era o estado com catálogo editorial na Beta). `avaliacao-v025-05` (`127.0.0.9:8593`, cinema editorial descartado), `avaliacao-v025-04` (`127.0.0.8:8592`) e `avaliacao-v025-03` (`127.0.0.7:8591`) seguem **preservados**. Os anteriores `avaliacao-v025-02` (`127.0.0.5:8589`) e `avaliacao-v025-01` (`127.0.0.4:8588`) seguem **parados com os dados preservados**; a avaliação da Beta 3 (`../nexora-avaliacao-beta3-01`, `127.0.0.3:8587`) ficou **intocada**.

## Histórico — 0.2.0-beta.3 — correções da Beta 2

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

- Commit `395915afedacfa6fdc2c2a1338df3ad3a53f5647` enviado para a `main` do repositório (privado à época).
- Tag anotada `v0.2.0-beta.3` e [pré-release privada](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets, atualizada para incluir a imagem Docker privada. A tag `v0.2.0-beta.2` foi preservada.
- **Imagem privada:** tags `v0.2.0-beta.3` e `latest` publicadas no pacote **privado** criado no GHCR do projeto; o pacote público antigo não foi alterado. O [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144) construiu e verificou a imagem (camadas, smoke, FFmpeg/Prisma, stack real com health `ok`/versão exata/SPA), publicou as duas tags e confirmou o pacote privado e a leitura anônima negada.
- **Workflow:** `.github/workflows/publish-ghcr-current.yml`, manual, restrito a `main`, confirmação explícita, tag SemVer a partir de v0.2.0 com CI verde e versão igual ao `package.json`; workflows históricos v0.1.0 preservados.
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
- **Ambiente:** backup local do código-base `6a4c680`. Versão enviada como tag `v0.2.0-beta.2` no repositório (privado à época), sem pré-release, imagem ou deploy. A [CI 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190) passou em testes/integração e auditoria, mas falhou no build da imagem (contexto Docker sem o setup de tipos do web) e no cenário 18 do E2E no Linux (menu de contexto selecionava a obra com o botão direito). Correções e validação local estão registradas na Beta 3. A regra de avaliação limpa está em `AGENTS.md`.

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
| Workflows de CI | **Verde na 0.2.5 enviada (29/12/2026)** | `ci.yml` atualizado (valida o `compose.yaml` único, build sem push); a árvore 0.2.5 foi enviada ao GitHub e a CI passou: run [52439880882](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52439880882), commit `536486f` — lint/tipos/testes+integração (**221 verificações OK**), E2E (**19 cenários na CI**), build da imagem **sem publicar** e auditoria (a etapa completa não bloqueia; registro 29/12/2026: produção 7 alertas — 4 altos, 3 moderados, sem críticas; completo 12 — 2 críticos, 6 altos, 4 moderados). Histórico 0.1: run 52238077854 verde em 28/12/2026 (commit `5dac6e1`, tag `v0.1.0`) |
| Publicação | **Release `v0.2.5` + imagem no GHCR público do projeto (29/12/2026, autorizadas)** | Código: tag `ba0e9ac`. Imagem: `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest` (run 52443560893, `main` em `6518528`; digest `sha256:5a4334335eb550f46962c32b2894e3830e93c880be9ebc0fb455de95eb6b34df`, linux/amd64; leitura anônima confirmada; camadas/smoke/stack isolada no runner). Histórico 0.1 (28/12/2026, privados): imagens `v0.1.0` em dois pacotes do GHCR do projeto (runs 52238662305 e 52241584341) — ver §7. Novas publicações (imagens futuras, deploy) continuam exigindo autorização explícita |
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

### 0.2.0-beta.1 — linha anterior (28/12/2026, não publicada) — Concluído em dev local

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

Concluído adiantado: identificação automática, edição manual de metadados com `lockedFields`, correção de episódio, dados técnicos via FFprobe, scan preservando decisão do usuário. **Concluído na 0.2.5: geração de pôsteres/miniaturas** (job `THUMBNAIL` via FFmpeg a partir do próprio vídeo, cache `NEXORA_CACHE_DIR/thumbnails`, rota `/api/artwork/:id`; ver seção 0.2.5 no topo). **Pendente (e declarado como tal no assistente):** provedores TMDB/AniList, busca de correspondência na UI, coleções, gestão de múltiplas versões, animes avançados, lixeira de obras.

### v0.5.0 — Player avançado — Parcial

Concluído: player Direct Play com legendas SRT/VTT, velocidade, PiP, atalhos, próximo episódio via `nextEpisode` do backend, retomada, painel técnico, retry de stream. Pendente: troca de faixas de áudio incorporadas, capítulos na UI (dados já armazenados/expostos), ASS/SSA.

### v0.6.0 — Transcodificação — Pendente

Transcodificação/remux/HLS real, aceleração por hardware (detecção de GPU devolve "não implementada"), fallback para MKV/HEVC. O assistente avançado informa que a etapa não está disponível. Job types `TRANSCODE`/`METADATA`/`SUBTITLE` existem no enum e o worker os rejeita como não suportados; **`THUMBNAIL` foi implementado na 0.2.5** (extração de quadros com FFmpeg). `hls.js` já está no frontend, carregado sob demanda.

### v0.7.0 — Administração completa — Parcial

Concluído: visão geral real, usuários/papéis/permissões com anti-escalada, sessões/revogação, armazenamento, auditoria, jobs com retry/cancel e **Aparência com padrão de interface do servidor** (`settings.manage`). Pendente: controle parental/PIN, 2FA, backup/restauração, diagnósticos ampliados.

### v0.8.0 — Recursos compartilhados — Pendente

Together/salas, WebSocket (polling atual), chat, downloads/offline, service worker PWA, notificações, integrações, API de plugins.

### v0.9.0 — Estabilização — Parcial

Concluído: suítes reais na árvore 0.2 (unit ~218+1 skip, integração 154, E2E 11/11 em duas execuções), lint 0/0, typecheck/build limpos, teste de sincronia de versão; **CI da 0.2.5 verde no GitHub** (run 52439880882, push `536486f`, 29/12/2026). Pendente: **validar Docker/Linux em execução real** (a CI builda a imagem sem publicar, mas nunca sobe a stack em host real), acessibilidade/teclado além do E2E, multi-navegador, aparelho real, upgrade testado sobre instalação Docker 0.1→0.2 (procedimento documentado, não executado).

### v1.0.0 — Primeira versão estável — Pendente

Apps nativos/TV, semver pleno com releases públicas, multi-instância, endurecimento, **licença definida** (ainda inexistente). Publicações históricas privadas de 28/12/2026 referem-se à `v0.1.0` (§7).

## 4. Funcionalidades — inventário

### Concluídas (implementadas e com testes registrados)

Setup atômico com **assistente novo (rápido 4 / avançado 11 etapas, rascunho retomável sem senha, resumo editável)** · **interfaces unificadas na rodada 07 — Beta e Minimalista idênticas** (desenho da Beta 3: menu lateral fixável, "Buscar no acervo", "Olá, {nome}", destaques rotativos pausáveis, primeiro acesso; `features/minimal/*` + `styles/minimal.css`; `data-ui` sempre `minimal`; `uiVariant`/`uiVariantOverride` e padrão do servidor continuam persistidos; catálogo editorial e Bricolage Grotesque **removidos**; estágios anteriores do ciclo — "sala de projeção"/`Newsreader`, unificação clássica, cinema editorial/`Italiana`+`Cormorant` — descartados) · **artes reais geradas do próprio vídeo (0.2.5)**: job `THUMBNAIL` via FFmpeg (still 640×360, fundo 1280×720, pôster 480×720 recorte central), cache `NEXORA_CACHE_DIR/thumbnails`, rota autenticada `GET /api/artwork/:id`, backfill/recriação pelo Escanear e limpeza de órfãs; a lista de episódios já exibe a `stillUrl` real · **"Pular configuração (modo de teste)" no assistente (0.2.5)**: gate `NEXORA_SETUP_SKIP` (ligado fora de produção/lançador local; **desligado por padrão em produção/Docker**), `skipAvailable` no status, `POST /api/setup/skip` (201 `{user, credentials}` + cookie, senha de uso único, 403/409/429, mesma advisory lock do setup), tela "Conta de teste criada" com trava `setupHold` para exibir a senha · login/sessões/RBAC/LibraryAccess · preferências por usuário (`uiVariant`/`uiVariantOverride`/`accentColor`/`reduceMotion`) + padrão do servidor (Administração → Aparência) · bibliotecas multi-diretório · armazenamento com status/deduplicação de filesystem · upload tus retomável com polling em lote e aviso de falha de rede · central de transferências · Caixa de Entrada (preview/edição/reprocessar/commit/ignorar/restaurar) · importação automática · scan de bibliotecas · identificação por nome + FFprobe · Direct Play com HTTP Range · legendas externas SRT/VTT · progresso serializado/histórico/favoritos/lista · Início/busca (limite 200)/detalhe · player customizado com retry e `nextEpisode` · administração (visão geral, bibliotecas, armazenamento, usuários/papéis, sessões, logs, jobs com resumo das miniaturas, aparências) · health/Swagger/auditoria · `versionName` + selo/aviso de beta na UI · UI responsiva (E2E desktop + celular emulado; 360/768/1440) · lint/typecheck/build limpos · version:sync testado · persistência pós-reinício (linha 0.1).

### Parciais

- Duplicidade (só checksum exato).
- Retomada após reload (reseleção de arquivo necessária).
- Artes: geração real existe desde a 0.2.5 (quadro do próprio vídeo via FFmpeg); sem provedores externos (TMDB/AniList), o **fallback clássico de inicial do título** aparece só enquanto a imagem ainda não foi gerada; pôster é recorte central 2:3 (pode cortar laterais); HDR não testado.
- PWA (só manifest), HLS (só `hls.js` sob demanda no player), metadados (só nome+probe; assistente declara pendências).
- Player: sem faixas de áudio incorporadas/capítulos na UI.
- Interface: duas **opções** (`uiVariant` `MINIMAL|BETA`) persistidas por conta e no padrão do servidor, mas hoje com **um único visual** (rodada 07: Beta = Minimalista com o desenho da Beta 3 — menu lateral fixável, "Olá", destaques rotativos, busca, primeiro acesso; `data-ui` sempre `minimal`). A separação de rotas/dados entre elas é inexistente por design (mesma API); a diferença visual entre variantes pode voltar em iterações futuras.
- E2E: **19+2 nesta rodada** (spec principal 19/19 + 2 opt-in de configuração rápida verificados); só Chromium (sem Firefox/Safari/aparelho real); sem fluxo do Content Manager, papel Kids, MKV no navegador, seleção de pasta pelo SO, leitor de tela e zoom 200%.
- Docker: configuração consolidada e documentada, porém **nunca executada nesta versão**.

### Pendentes/bloqueadas

Transcodificação/remux/HLS real · aceleração por hardware · provedores de metadados TMDB/AniList e artes externas · animes avançados · coleções/avaliações · Together/WebSocket/chat · downloads/offline/SW · controle parental/PIN · 2FA · backup/restauração · lixeira de obras · editor em massa · duplicados por fingerprint · limite de velocidade de upload · notificações · integrações/plugins · apps nativos/TV. (Artes locais geradas do vídeo **deixaram de ser pendentes na 0.2.5**.) **Bloqueado por ambiente:** validação Docker real neste host (sem Docker; a CI apenas builda a imagem sem publicar). **Publicação de código da 0.2.5 concluída em 29/12/2026** (autorização explícita: push + release `v0.2.5` + repo público); publicar imagens/deploy exige nova autorização do dono. Músicas/fotos ficam para versões futuras (depois do vídeo).

## 5. Limitações vigentes

- API em instância única (travas de upload/Inbox em memória).
- `TRUST_PROXY` errado degrada limites/IPs (ver SECURITY.md); Swagger público; setup exposto na rede até conclusão.
- MKV/HEVC podem não tocar sem transcodificação; sem troca de áudio incorporado/capítulos no player; metadados externos não implementados (o assistente informa).
- `.trash` de uploads ignorados nunca é limpo automaticamente; sem limite de velocidade de upload.
- `npm audit` completo acusa alertas conhecidos em dev/ferramentas (2 críticos, 6 altos, 4 moderados); produção sem críticas (registro 28/12/2026).
- Build web mantém aviso de chunk > 500 kB do Vite; o build da avaliação atual (rodada 07) serve `index-DcOnlUmb.js`, sem tamanho reafixado nesta rodada (medidas de árvores anteriores ficam datadas em `TASKS.md`); com o catálogo editorial removido não há mais chunk sob demanda da Beta — `hls.js` segue separado e sob demanda.
- **Interface única na prática (rodada 07):** as opções Beta e Minimalista persistem (`uiVariant` por conta + padrão do servidor), mas renderizam **o mesmo desenho** (Beta 3: menu lateral fixável, busca, "Olá", destaques rotativos, primeiro acesso; `data-ui` sempre `minimal`; mesma descrição/prévia no seletor, mudando só nome/marcação). Catálogo editorial e Bricolage Grotesque foram **removidos**; a tentativa "cinema editorial" (Italiana/Cormorant, clamp de 3 linhas) também. Pré-1.0: pode mudar de novo; a conferência visual desta rodada usou **catálogos vazios simulados** e **vídeos sintéticos**.
- O **"Pular configuração (modo de teste)"** é exclusivo para desenvolvimento/testes: ligado por padrão só fora de produção (`NODE_ENV !== 'production'`) e pelos lançadores de teste; **desligado no Docker/Compose** (`NEXORA_SETUP_SKIP:-false`). Habilitá-lo em servidor exposto permite que **qualquer visitante crie um administrador**.
- Artes geradas exigem processamento: acervo já indexado e cache apagado só ganham/recriam imagens após **Escanear** (ou mudança de conteúdo); pôster é recorte central (pode cortar laterais); a limpeza horária remove só órfãs próprias com mais de 1 h.
- A configuração Docker da 0.2 nunca foi construída/subida; tamanho e comportamento reais da imagem são desconhecidos até validar.
- Licença **não definida** (a publicação de 29/12/2026 não alterou a licença); repositório público desde 29/12/2026, com release `v0.2.5` (código) **e imagem pública `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`**. O histórico de GHCR (§7) não é o caminho da 0.1→0.2; a via oficial da tag continua o build local pelo `compose.yaml` (a imagem pronta é a alternativa documentada).

## 6. Docker/Compose: comparação e upgrade 0.1 → 0.2

| Aspecto | Linha 0.1 (histórico, arquivos removidos) | Linha 0.2 (desde a beta.1; atual `0.2.5`) |
|---|---|---|
| Arquivos | 4 compose (~400 linhas somadas: `docker-compose.yml` 124, `docker-compose.dev.yml` 13, `docker-compose.hd.yml` 140, `docker-compose.download.yml` 123) + `Dockerfile.download` | **1 `compose.yaml`** + Dockerfile único em `infrastructure/docker/` |
| Obtenção da imagem | `NEXORA_IMAGE`/GHCR privado como via de distribuição de teste | **Build local** `nexora:<versão>` (na 0.2.5, `nexora:0.2.5`; `pull_policy: build`) **ou imagem pública** `ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest` (desde 29/12/2026, run 52443560893); worker reutiliza a mesma imagem; o pacote privado histórico é da beta.3 |
| Dados | volumes nomeados por pasta (`uploads`, `backups`…) + `NEXORA_MEDIA_PATH`/`/HD/nexora` | um `NEXORA_DATA_PATH` (padrão `./data`) com `media`/`uploads`/`cache`/`transcode`/`backups` criados automaticamente; `config`, `postgres-data`, `redis-data` permanecem volumes nomeados |
| Variáveis obrigatórias | além das senhas, caminhos/imagens | só `POSTGRES_PASSWORD` e `REDIS_PASSWORD` |
| Portas | 8585 publicada | igual; PostgreSQL/Redis apenas na rede interna |

**Upgrade de uma instalação 0.1.0 (procedimento documentado em docs/DOCKER.md, ainda não executado em Docker real):** o banco migra sozinho (`prisma migrate deploy` no entrypoint da API); mídia em `./media` ou `/HD/nexora/media` deve ser apontada em `NEXORA_DATA_PATH/media`; **uploads/backups que estavam em volumes nomeados precisam ser copiados para `NEXORA_DATA_PATH/uploads` com a stack parada e backup do banco feito antes**.

**Ponto de restauração local:** tag `pre-0.2.0` (= commit `73cc7fc`, "ponto local antes da 0.2.0-beta.1") e o zip `nexora-pre-0.2.0.zip` na pasta pai do projeto; `git checkout pre-0.2.0` reverte a árvore se necessário. **Não apagar volumes nem banco** ao voltar.

## 7. Registro histórico de distribuição (linha 0.1 — 28/12/2026, privado)

Mantido como referência datada; **não se aplica à instalação da 0.2** (compose local único, sem GHCR):

- Push do `main` (`5dac6e1`, tag `v0.1.0`) em `Abacaximoon/nexora-0.1`; CI run 52238077854 verde (quality com integração, e2e, docker sem push, audit); `publish-ghcr.yml` run 52238662305 publicou a imagem `v0.1.0` como **pacote privado** no GHCR do projeto (digest `sha256:fbce3692…26644a0`; repo e pacote PRIVATE, leitura anônima negada na verificação pós-push).
- CI do commit `d1c7b8a` (run 52241577044) verde nos quatro trabalhos; `publish-download-image.yml` (run 52241584341) criou a imagem `v0.1.0` em outro pacote do GHCR do projeto (privado após o envio, digest `sha256:e452ed46…15c4aa1`), com inspeção de camadas e teste da stack no runner Linux. Pendências da época (tornar esse pacote público, teste no Dockge) ficaram **sem efeito prático** com a consolidação 0.2: a instalação deixou de depender de registro e os workflows de publicação permanecem manuais e travados na tag `v0.1.0`.
- Em nenhum momento houve release pública, anúncio de estabilidade ou licença.

## 8. Observações do repositório (sessão de documentação 28/12/2026)

1. **Correções de consistência aplicadas nesta revisão:** contagem de permissões era "19" nas docs — o catálogo atual (e o do tag `v0.1.0`) tem **18** códigos; `docs/API.md` citava `VALIDATION_FAILED`, código inexistente — o pipe real lança `VALIDATION_ERROR`; números de suítes desatualizados (166/137/10-10 → 218/154/11-11) substituídos pelos registros da reexecução 0.2, com os antigos mantidos como histórico datado.
2. **Pendência menor conhecida:** a regex `EXTENSION` de `packages/shared/src/media-name.ts` não remove `.ssa` ao interpretar nomes (a extensão consta de `SUBTITLE_EXTENSIONS`); não afeta vídeos.
3. **Edições concorrentes:** README, CHANGELOG, SECURITY, DEVELOPMENT (tabelas de env/Docker), `docs/API.md`, `docs/DOCKER.md` e `docs/LICENSES.md` receberam edições parciais das sessões de backend/infra; esta revisão completou a coerência entre arquivos. `compose.yaml` ainda não estava versionado (arquivo novo, untracked) — os demais docs refletem a árvore observada ao final.
4. **Nada foi commitado/publicado por esta sessão de documentação** (por restrição da fase e por regra do projeto).

## 9. Próximos passos (sem prazos)

1. Executar a stack 0.2 em Docker real (build, subida, healthchecks, PUID/PGID, `:ro`, hardlink cross-volume) — hoje **bloqueada** pela ausência de Docker no host; a cargo do usuário quando houver ambiente.
2. Validar o upgrade 0.1→0.2 sobre uma instalação Docker real (cópia de volumes → `NEXORA_DATA_PATH`).
3. **Concluído em 29/12/2026 (autorização explícita do dono):** árvore 0.2.5 enviada ao GitHub com CI verde (run 52439880882), release pública de código `v0.2.5` e repositório tornado público; os workflows de imagem travados em `v0.1.0` seguem preservados e publicar imagens/deploy continua exigindo autorização.
4. Cobrir no E2E: Content Manager, modo rápido até a conclusão, "reduzir animações" pelo assistente, MKV no navegador, seleção de pasta, pausar/retomar na UI.
5. Acessibilidade além do E2E (leitor de tela, zoom 200%), multi-navegador e aparelho real.
6. Avaliar redução do chunk principal do web (aviso do Vite > 500 kB).
7. Decidir licença com o mantenedor (o repositório ficou público em 29/12/2026, mas **sem `LICENSE`**: nada é formalmente redistribuível).
8. Avançar v0.3 residual (editor em massa, rate limit de upload, fingerprint) ou o resto da v0.4 (provedores externos de metadados, coleções, gestão de versões na UI) — a geração de pôsteres/miniaturas foi entregue na 0.2.5 — decisão do dono.
