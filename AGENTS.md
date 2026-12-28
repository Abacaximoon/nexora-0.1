# AGENTS.md — instruções para agentes de código

Este arquivo orienta agentes de IA e robôs que trabalham neste repositório. A fonte da verdade é **o código**; a documentação descreve o estado atual e pode atrasar. Em caso de divergência, o código vence — e a divergência deve ser reportada, não "corrigida" silenciosamente na documentação.

## Regra permanente — avaliação local limpa de cada versão (desde 0.2.0-beta.2)

- Separe o ambiente de desenvolvimento, o de testes automatizados e o de avaliação. Cada versão deve ser entregue em **um ambiente de avaliação novo**, criado **depois** dos testes, com banco, fila Redis, sessões, caches, configuração, caminhos de mídia e uploads inéditos. Use nomes de projeto, volumes e diretórios exclusivos por versão e execução. Não reutilize `.env`, cookies, dados ou chaves de instalações anteriores; use uma origem local nova para isolar também o armazenamento do navegador.
- Não apague nem redefina o ambiente anterior para obter uma instalação limpa. Nunca apague mídias originais, bancos ou volumes existentes. Não faça limpeza global do Docker. Se um caminho ou nome já estiver em uso, escolha outro. Valide migrações em uma cópia de teste separada.
- No ambiente entregue, não rode seeds, integração ou E2E. Não crie administrador, sessão, biblioteca personalizada nem mídia e não conclua o assistente. Apenas **Não classificados** deve ser criada automaticamente no momento apropriado da configuração. Uma atualização de instalação existente é um fluxo separado: deve preservar todos os registros e arquivos.
- Antes da entrega, confirme por leitura a versão, saúde, `needsSetup: true`, catálogo e contas vazios, e a tela inicial de `/setup`. Registre os resultados, o endereço de loopback e as limitações em `TASKS.md`. Escute somente na máquina local. Não faça publicação, push, túnel nem deploy externo.

## Estado do projeto

O Nexora está **abaixo de v1.0** (fatia vertical da v0.2 + adiantamentos da v0.3; versão atual `0.2.0-beta.3` no `package.json` e no `compose.yaml`), **entregue e publicada como pré-release privada com código-fonte e imagem Docker privada**: commit `395915a` na `main` do repositório privado, tag `v0.2.0-beta.3` e [release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3) sem assets, editada para referir a imagem e o run. A imagem existe **apenas como pacote privado** `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3`/`latest`), publicado com autorização explícita pelo workflow `publish-ghcr-current.yml` ([run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); os pacotes `ghcr.io/abacaximoon/nexora` (público) e `ghcr.io/abacaximoon/nexora-0.1` (histórico) estão intactos. Não há deploy. A CI passou em todos os trabalhos — lint, tipos, testes/integração, E2E, build da imagem e auditoria ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); validação local (362 unitários, integração 186/0, E2E 21/21; Docker/Dockge real no host e upgrade 0.1→0.2 com dados não testados) em `TASKS.md`. Registros anteriores: a tag `v0.2.0-beta.2` mantém-se como histórico, sem pré-release, e sua CI ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria mas falhou no build da imagem (compilação web) e no cenário E2E 18 (menu com botão direito) no Linux; a tag `v0.1.0` e a imagem GHCR privada de 28/12/2026 são históricos da linha 0.1. Não descreva funcionalidades planejadas como se existissem. Funcionalidades listadas como "não implementadas" em `README.md`/`TASKS.md` continuam não implementadas até alguém codar e testar.

## Estrutura

```
apps/api        NestJS 11 (controllers em módulos por domínio: setup, auth, storage,
                libraries, uploads, inbox, media, stream, playback, catalog, admin)
apps/worker     BullMQ: import-upload, scan-library, reprocess-inbox, cleanup
apps/web        React 19 + Vite (features/ por domínio, pages/, components/ui = design system;
                duas interfaces sobre a mesma API: MINIMAL e BETA via `data-ui` no <html> —
                o JS da Beta é carregado sob demanda e a Minimalista não o baixa)
packages/database  Prisma schema + migrations
packages/shared    Contratos de tipos, permissões, parser de nomes de mídia, senha
packages/config    loadEnv validado
packages/media     PathGuard, walk, ffprobe, tus, legendas, Range, arquivos atômicos
packages/catalog   Registro de mídia, importação, disponibilidade, jobs, Inbox
scripts/           generate-env.mjs, integration.mjs, run-optional.mjs, version.mjs (sync),
                   check-image.mjs, check-ghcr-private.mjs (e os testes *.test.mjs da raiz)
compose.yaml       Único arquivo de instalação (4 serviços; build local da imagem nexora:<versão>)
infrastructure/docker  Dockerfile, entrypoint.sh, assemble-runtime.mjs, runtime-rules.mjs, smoke.cjs
tests/e2e          Playwright (playwright.config.ts na raiz; exige app em execução e estado limpo)
docs/              DOCKER.md, API.md, LICENSES.md
```

## Comandos

```sh
npm run build                 # pacotes + api + worker + web (web é tolerado via run-optional)
npm run typecheck             # tsc --noEmit em tudo
npm run lint / lint:fix       # ESLint 9 plano (eslint.config.mjs; foco em bugs, estilo fora)
npm test                      # unitários (vitest por workspace)
npm run test:integration      # integração REAL (exige PostgreSQL/Redis de teste e FFmpeg; apaga o banco de teste)
npm run test:e2e              # Playwright contra app em execução e estado limpo (ver DEVELOPMENT.md)
npm run prisma:migrate:dev    # gerar/aplicar migração em dev
npm run dev:api / dev:worker  # desenvolvimento; web: npm run dev -w @nexora/web
```

Node >= 24. A pasta `.github/workflows/` traz CI (`ci.yml`: lint, typecheck, testes, integração, E2E com Chromium, validação do `compose.yaml` único e build da imagem **sem publicar**, `npm audit`) e **três** workflows de publicação manuais: `publish-ghcr.yml` e `publish-download-image.yml` (**travados na tag `v0.1.0`**, preservados como histórico) e o novo `publish-ghcr-current.yml` (executa na `main`, exige `confirm`, tag SemVer ≥ 0.2 e CI verde; constrói, inspeciona, sobe stack de teste e publica **pacote privado**). Registro histórico (linha 0.1): validados com actionlint 1.7.12 e executados com sucesso em 28/12/2026 (push `main` commit `5dac6e1`, tag `v0.1.0`; run da CI 52238077854 verde; run de publicação 52238662305 publicou `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` como pacote **privado** — repo/pacote PRIVATE e leitura anônima negada na verificação pós-push). **A linha 0.2 foi enviada ao repositório privado** (`main` + tag `v0.2.0-beta.2`, mantida como histórico, sem pré-release); a CI dessa tag ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário E2E 18 (menu com botão direito) no Linux. A **`0.2.0-beta.3`** foi entregue: commit `395915a` na `main` privada, tag `v0.2.0-beta.3`, pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets, editada para referir a imagem e o run) e CI verde em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Com autorização explícita, `publish-ghcr-current.yml` publicou a imagem como **pacote privado** `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3`/`latest`; run [52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); os pacotes `ghcr.io/abacaximoon/nexora` (público) e `ghcr.io/abacaximoon/nexora-0.1` (histórico) permanecem inalterados. Release pública, deploy ou tocar nesses pacotes continuam exigindo autorização explícita. A versão mora só no `package.json` raiz: rode `npm run version:sync` após alterá-la (replica em workspaces, lockfile e `compose.yaml`); `npm test` falha se houver divergência. Mantenha a barra local antes de qualquer push: `lint`, typecheck, testes e, quando o ambiente permitir, a integração (`test:e2e` exige app em execução e estado limpo). No Windows, parar API/worker antes de mexer no backend: rodar `prisma generate` com o app aberto falha com EPERM (binário em uso).

## Regras de qualidade (obrigatórias)

1. **Sem credenciais fixas.** Nada de senhas, tokens ou chaves em código, exemplos, testes ou docs. Variáveis vêm de `packages/config`. O `.env` gerado por `scripts/generate-env.mjs` está fora do git.
2. **Sem dados fictícios.** Não invente catálogo, usuários, métricas, nomes de filmes ou "exemplos" de resposta que não venham do código/execução real. Em docs e testes, use fixtures obviamente sintéticas e declaradas como tal.
3. **Sem botões mortos.** Toda ação da interface chama uma rota real existente ou fica explicitamente desabilitada com explicação. Não crie UI que simula sucesso.
4. **Testes antes de concluir.** Rode `npm run typecheck`, `npm test` e os testes de integração/E2E quando o ambiente (banco/Redis/FFmpeg) permitir. Declare na entrega o que **não** foi testado — nunca afirme validação que não ocorreu.
5. **Migrações aditivas e versionadas.** `prisma migrate dev` gera a pasta em `packages/database/prisma/migrations`. Nunca edite migração aplicada; nunca apague colunas de fase anterior sem plano de downgrade aditivo (padrão atual: `NOT NULL` só com default, CHECKs explícitos). O schema carrega tabelas reservadas para fases futuras (TranscodeSession, WatchRoom, Notification, Backup) — não as "limpe".
6. **Contratos API/frontend:** ver abaixo. Qualquer mudança de forma de resposta exige atualizar os três lados + testes.
7. **Idioma pt-BR** em mensagens de usuário, erros, logs apresentados e documentação. Código (identificadores) em inglês.
8. **Escopo pequeno.** Uma entrega por mudança coesa; não refatore módulos vizinhos "de quebra".
9. **Sem Docker socket, sem containers privilegiados.** Nada de `/var/run/docker.sock` em compose, `privileged: true` ou `--net=host` sem justificativa revisada.
10. **Não publique nada** (GHCR, npm, GitHub Pages, releases, issues) sem autorização explícita do dono do projeto. Não faça commit sem solicitação.
11. **Design da interface.** Em qualquer mudança de interface, carregue a skill `frontend-design` antes de editar. Se ela não estiver disponível, avise.

## Onde estão os contratos (fonte da verdade)

| Contrato | Local |
|---|---|
| Tipos de API/enums compartilhados | `packages/shared/src/types.ts` (espelha enums do Prisma) |
| Permissões e papéis padrão | `packages/shared/src/permissions.ts` |
| Rotas, guards e DTOs reais | `apps/api/src/**` (controllers + decorators `RequirePermissions`) |
| Formato de erro | `apps/api/src/core/errors.ts` + `core/exception.filter.ts` (`{error:{code,message,details?}}`) |
| Tipos do frontend | `apps/web/src/lib/types.ts` (cópia deliberada do contrato, para o bundle não depender de CJS — manter em sincronia com `shared`) |
| Schema do banco | `packages/database/prisma/schema.prisma` |
| Fila/jobs | `packages/catalog/src/jobs.ts` (fila `nexora`, `dedupeKey`, MAX_ATTEMPTS) |

Ao adicionar endpoint: controller + guard de permissão + tipo em `shared` **e** em `web/src/lib/types.ts` + entrada em `docs/API.md` + verificação no Swagger.

## Cuidados de segurança específicos deste repo

- Streaming e leitura de arquivos **sempre** por `PathGuard` (`packages/media/src/paths.ts`): caminho vem do banco, revalidado contra `NEXORA_MEDIA_ROOTS`, sem seguir symlink para fora, checado a cada acesso. Não crie rota que abra caminho informado pelo cliente.
- ffprobe roda via `execFile` sem shell, com `-protocol_whitelist file` — não remova a whitelist nem adicione protocolos.
- Setup e admin usam advisory locks do PostgreSQL (`pg_advisory_xact_lock`); as travas de upload/Inbox são **em memória** — a API deve rodar em instância única. Documente qualquer nova trava.
- Senhas: argon2id com semáforo (`ARGON2_CONCURRENCY`); sessões: token opaco, hash SHA-256 no banco, cookie `HttpOnly`+`SameSite=Lax`+`Secure` condicional. O guard global valida `Origin` em métodos não seguros — não torne rotas `@Public()` sem necessidade real.
- Erros nunca vazam caminhos absolutos do servidor nem hashes; mensagens de falha de jobs são genéricas (detalhes ficam no log do worker).
- Não exponha `GET /api/setup/status` com `availableRoots` depois do setup (já é condicionado); mantenha esse comportamento.
- Swagger (`/api/docs`) é público por decisão atual (rede local/VPN). Se endurecer, documente em `SECURITY.md`.

## Ferramentas que ainda não existem

Transcodificação, HLS, metadata externa, WebSocket, backup, 2FA, controle parental. Se uma tarefa pedir para "terminar" uma delas, confirme o escopo com o dono; não entregue stubs apresentados como conclusão.
