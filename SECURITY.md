# Política de segurança

## Versões suportadas

| Versão | Suporte |
|---|---|
| `1.x` | Não existe ainda — o projeto é pré-1.0 |
| `0.2.0-beta.3` (desenvolvimento) | Linha atual — pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), sem assets binários, editada para referir a imagem e o run), CI verde em todos os trabalhos ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)); imagem publicada **apenas** como pacote **privado** `ghcr.io/abacaximoon/nexora-private` (`v0.2.0-beta.3`/`latest`, run 52363117144), sem deploy; correções na linha de desenvolvimento, sem backport |
| `0.2.0-beta.2` (histórico) | Tag mantida, sem pré-release; sua CI passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário E2E 18 no Linux ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) |

Não há releases **públicas**. A versão atual `0.2.0-beta.3` é publicada como pré-release **privada** de código-fonte, e sua imagem existe apenas no pacote **privado** `ghcr.io/abacaximoon/nexora-private` (sem deploy; o pacote público `ghcr.io/abacaximoon/nexora` e o histórico `ghcr.io/abacaximoon/nexora-0.1` não foram tocados). Enquanto não houver artefatos públicos, qualquer relatório considera o estado do branch principal.

## Como reportar uma vulnerabilidade

Este é um repositório privado, **sem endereço público de segurança definido** (não invente um e-mail; ainda não existe `security@` nem canal formal). Use o **canal privado do GitHub do proprietário do repositório** (DM/issue privada no projeto privado) e inclua:

- descrição do problema e da rota/arquivo afetados;
- versão/commit afetado;
- passos de reprodução mínimos (sem dados reais de terceiros);
- impacto potencial e, se possível, correção sugerida.

Não publique a vulnerabilidade em issues, fóruns ou PRs antes da correção. Não teste contra instâncias de terceiros sem autorização.

## Modelo de segurança (o que o código realmente faz)

### Identidade e sessão

- **Setup atômico**: transação única com `pg_advisory_xact_lock('nexora.setup')` + dupla checagem + flag `setup.completed` (chave primária) e "existe usuário" como segunda barreira. A primeira conta criada é Administrator. Rate limit de 20 tentativas/10 min por IP.
- **Senhas**: argon2id (`memoryCost` 64 MiB, `timeCost` 3, `parallelism` 1 — acima do mínimo OWASP), política mínima 10–128 caracteres com letras + número/símbolo (`packages/shared/src/password.ts`), concorrência limitada por semáforo (`ARGON2_CONCURRENCY`, padrão 2) para proteger a RAM.
- **Sessões**: token aleatório de 32 bytes (base64url) apresentado **apenas** no cookie; o banco guarda `SHA-256(token)` (`Session.tokenHash`), com expiração (`SESSION_TTL_DAYS`), revogação e touch limitado a 1×/min. Logout revoga; admin revoga outras sessões (nunca a própria; `assertWithinActor` impede revogar sessão de papel com permissões que o ator não tem).
- **Cookie**: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` quando `COOKIE_SECURE=true` ou `NEXORA_PUBLIC_URL` é https.
- **CSRF**: além do `SameSite=Lax`, o `AuthGuard` rejeita (403 `ORIGIN_NOT_ALLOWED`) métodos não seguros cuja `Origin` não bata com o `Host`, com `NEXORA_PUBLIC_URL` ou `CORS_ORIGINS`.
- **Força bruta**: bloqueio progressivo por conta (5 falhas → 1 min, 8 → 5 min, 11+ → 15 min), contador zera só em login bem-sucedido ou reset de senha pelo admin; limite adicional de 20 tentativas/15 min por IP; resposta com dummy hash para tempo uniforme; conta bloqueada/inativa responde igual a senha errada.

### Autorização

- Guard global NestJS; cada rota declara permissões (`@RequirePermissions`, `@RequireAnyPermission`) — os 18 códigos vivem em `packages/shared/src/permissions.ts`; papéis padrão Administrator/Content Manager/User/Guest/Kids com seed idempotente. Preferências de interface (`uiVariant`/`accentColor`/`reduceMotion`) são por usuário (`PATCH /api/auth/preferences`, só a própria conta) e o padrão do servidor exige `settings.manage`.
- **Escopo de dados no backend**: `visibleLibraries`/`visibleItems` restringem catálogo, busca, home, playback, uploads e Inbox por `LibraryAccess` (Administrator vê tudo); recurso inacessível responde 404 (não 403) para não revelar existência; uploads são do dono (ou Administrator para leitura; cancelar/reprocessar só o dono); decisões da Inbox exigem papel **e** acesso à biblioteca (`canDecide`); um envio retomado só anda enquanto o dono alcança o destino. Na beta.2: **destino explícito de upload sem acesso é recusado** (o servidor nunca o substitui por outro), e a biblioteca de sistema **Não classificados** — criada só depois de configurada a instalação — é liberada exatamente aos papéis com `media.upload` (sincronizado quando um papel é criado/editado; Administrator sempre), protegida contra exclusão, renomeação, troca de tipo/pastas; caminhos de prefixo `.nexora-` são vetados como pasta manual.
- **Operações em massa autenticadas e limitadas** (beta.2): `POST /api/libraries/move` (`library.view` + `library.manage`) e `PATCH /api/libraries/batch` (`library.view` + `media.edit_metadata`) aceitam **no máximo 500 ids** únicos, todos revalidados contra a visibilidade do ator sob advisory locks dos catálogos envolvidos (404 se algum id escapar do alcance; 409 em corrida); a movimentação é **lógica** — arquivos nunca são copiados nem removidos do disco. `DELETE /api/libraries/:id` só remove biblioteca vazia ou com `transferTo` explícito (obras e pendências da Inbox mudam de biblioteca antes).
- Regras administrativas: ninguém concede permissões que não possui (`assertWithinActor`); alterações que podem remover o último Administrator são serializadas por advisory lock; papéis de sistema não são excluídos casualmente.

### Sistema de arquivos

- **PathGuard** (`packages/media/src/paths.ts`) em todo acesso: raízes permitidas via `NEXORA_MEDIA_ROOTS`, exigência de caminho absoluto, comparação lexical **e** por `realpath` (com ancestral existente mais próximo), rejeição de symlinks quebrados e de escapes; `resolveInside` para subcaminhos do banco.
- Caminhos de arquivo vêm sempre do banco e são revalidados a cada requisição de streaming/legenda/preview; path traversal injetado no banco responde 404 `FILE_UNAVAILABLE` sem vazar o caminho.
- Walk de scan ignora entradas ocultas/`.tmp`/`.part`/lixeiras de SO e **não segue** symlink de diretório; symlink de arquivo só entra se o destino permanece no volume; nada é apagado por scan.
- Publicação de import: hardlink quando possível; senão cópia para temporário UUID + renomeação sob trava; exclusão da origem apenas após commit e nunca quando origem==destino.
- Descarte de duplicado (`SKIP`): remove **somente** o temporário do próprio upload, e só depois de o descarte estar confirmado no banco; `REVIEW` mantém o arquivo em `.incoming` como conflito para decisão humana. A detecção compara tamanho + SHA-256 dentro da biblioteca, sob trava do catálogo; candidato ausente/inacessível nunca justifica descarte.
- Locais somente leitura ou `UNAVAILABLE` não recebem escrita; montagem sumida não marca mídia como ausente.

### Processamento de mídia

- FFprobe via `execFile` **sem shell** (caminho é argumento separado), com `-protocol_whitelist file` (bloqueia SSRF via playlist/mkv disfarçado), timeout 120 s, `maxBuffer` 16 MiB, `SIGKILL` no timeout; `ffmpeg` é descoberto apenas para `-version`.
- Parse do probe rejeita playlists (`hls`/`concat`) e exige faixa de vídeo real; campos textuais truncados.
- Uploads: validações de protocolo tus (ver `docs/API.md`), `Content-Length` obrigatório, corpo nunca maior que `Upload-Length`, conversão SRT→VTT limitada a 10 MiB na mesma pasta do vídeo.
- Reserva de espaço (`NEXORA_UPLOAD_RESERVE_BYTES`) protege o filesystem compartilhado com PostgreSQL/Redis em instalação de disco único; 507 antes de encher.

### Superfície HTTP

- helmet (HSTS automático com URL pública https; CSP desativada por decisão atual — SPA e Swagger UI), body JSON ≤ 256 kB, CORS desligado por padrão (same-origin), `requestTimeout`/`keepAliveTimeout` calibrados para links lentos.
- **Escuta restrita por padrão (beta.2)**: fora de contêiner a API binda `127.0.0.1` (`NEXORA_HOST`, vazio por padrão; dentro de contêiner detectado usa `0.0.0.0`, onde só a porta publicada alcança), e o `compose.yaml` publica `127.0.0.1:8585` por padrão (`NEXORA_BIND_ADDRESS` libera a rede explicitamente). Sem essa escolha, setup/Swagger/logins ficam inacessíveis à LAN — menos superfície acidental.
- Erros padronizados `{error:{code,message,details?}}`; 5xx não vazam stack; mensagens de falha de job são genéricas (detalhes só em log do worker, que por sua vez pode conter caminhos — não exponha stdout do worker).
- Auditoria persistente (`AuditLog`) de eventos de auth e mutações de acervo/configuração; tela de registros para revisão.

## Limitações atuais (sejam explícitas)

- **Sem 2FA, sem controle parental/PIN, sem criptografia em repouso de metadados e sem backups** — planejados (ROADMAP v0.4/v0.6/v0.8), não implementados.
- **Setup é público na rede até ser concluído** (`GET /api/setup/status` e `POST /api/setup` sem sessão): quem alcançar a porta antes da configuração vira administrador. Desde a beta.2 o padrão já escuta só em loopback (ver "Superfície HTTP"), mas ao liberar `NEXORA_BIND_ADDRESS`/`NEXORA_HOST` para a rede conclua o setup **antes** de qualquer acesso externo.
- **Confiar em proxy exige `TRUST_PROXY` correto**: com `0` atrás de proxy, todos os clientes dividem o IP (e o limite) dele; valor maior que o real permite **forjar IP**. O limite por IP é em memória (por processo).
- **Travas em memória** (upload/Inbox/rate limit de setup/login): a API deve rodar em **uma única instância**; escalar horizontalmente exigiria locks compartilhados.
- **Swagger e `/api/openapi.json` são públicos** — expõem o contrato da API. Aceitável em LAN/VPN; avalie proteger antes de qualquer exposição maior.
- Sem CSP (SPA em same-origin; conteúdo de mídia é binário), sem verificação de integridade de subresources, sem rotação automática de cookie além do TTL.
- A checagem de `Origin` não cobre clientes não-navegador (API direta) — a proteção real deles é a sessão em cookie.
- **Docker/Compose não foram executados no host de desenvolvimento** (sem Docker ali). O **build da imagem foi validado na CI da linha 0.1** (job `docker`, run 52238077854, 28/12/2026: configs base+dev da época, build, inspeção FFprobe, arquivos e `sh -n` no entrypoint). Na linha 0.2, a tag `v0.2.0-beta.2` falhou no job de imagem (compilação web) — [run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190); na `0.2.0-beta.3` o **build da imagem passou no job `docker` da CI** ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215), que não publica); a publicação aconteceu depois, **apenas no pacote privado** `ghcr.io/abacaximoon/nexora-private`, pelo `publish-ghcr-current.yml` com stack de teste no runner ([run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)). Subida da stack **no host do usuário**, healthchecks/SIGTERM/`:ro` em ambiente real, hardlink cross-volume real e o upgrade com dados da 0.1 **seguem sem teste** — verificação de implantação cabe ao usuário.
- **CI executada e verde no GitHub em 28/12/2026 na linha 0.1** (run 52238077854, commit `5dac6e1`/tag `v0.1.0`): `.github/workflows/ci.yml` (jobs `quality` — lint, typecheck, testes, build, integração com Postgres 17/Redis/FFmpeg —, `e2e` — Playwright/Chromium —, `docker` — valida Compose e faz build da imagem sem publicar — e `audit`) passou. `publish-ghcr.yml` foi restrito a dispatch manual na tag `v0.1.0` com `confirm=true`; a execução 52238662305 publicou a imagem **privada** `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` com verificação pós-push (repo e pacote PRIVATE, leitura anônima negada; digest `sha256:fbce3692dff2b3fa598dc3ba79ec62ebc14b24cad143c4be4efbde56a26644a0`). Não há release pública nem licença definida. **Fase 0.2:** a `0.2.0-beta.3` foi enviada à `main` do repositório privado (commit `395915afedacfa6fdc2c2a1338df3ad3a53f5647`), rotulada com a tag `v0.2.0-beta.3` e publicada como pré-release privada com código-fonte e imagem Docker privada ([release](https://github.com/Abacaximoon/nexora-0.1/releases/tag/v0.2.0-beta.3), **draft=false, prerelease=true, sem assets binários**, editada para referir a imagem e o link do run). A CI passou em todos os trabalhos — lint, tipos, testes/integração, E2E, build da imagem Docker e auditoria ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)). Com autorização explícita, o novo workflow manual `publish-ghcr-current.yml` (executa na `main`; exige `confirm`, tag SemVer ≥ 0.2 e CI verde; constrói, inspeciona, sobe stack de teste e publica como privada) publicou a imagem **somente** no pacote **privado** `ghcr.io/abacaximoon/nexora-private` (tags `v0.2.0-beta.3` e `latest`) — [run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144), sucesso. O pacote público `ghcr.io/abacaximoon/nexora` e o histórico privado `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` **não foram alterados**; os workflows travados na `v0.1.0` seguem preservados. A tag anterior `v0.2.0-beta.2` fica como histórico, sem pré-release; sua CI passou em testes/integração e auditoria, mas falhou no build da imagem (compilação web) e no cenário E2E 18 no Linux ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)). Deploy, release pública ou tocar nos demais pacotes seguem exigindo autorização explícita.
- **Auditoria de dependências** (registro de 28/12/2026): `npm audit --omit=dev --audit-level=critical` passa (0 críticas em produção; o job `audit` da CI bloqueia só isso). O relatório completo, incluindo dev/ferramentas, ainda acusa **2 críticas, 6 altas e 4 moderadas** (cadeia Prisma CLI/BullMQ/Vitest) — limitação conhecida a corrigir na estabilização.

### O que já foi verificado vs. pendente (registro datado de 28/12/2026 — árvores 0.1 e 0.2.0-beta.1)

As execuções da árvore `0.2.0-beta.2` (suítes ampliadas: E2E com 19 cenários + 2 opt-in, unitários das áreas novas, verificação de ambientes isolados por perfil de loopback) têm resultados registrados em `TASKS.md`, não nesta tabela. Na `0.2.0-beta.3` essas suítes passaram localmente (362 unitários, integração 186/0, E2E 21/21) e a CI completa passou verde ([run 52357405215](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52357405215)), com o build da imagem validado na CI e publicado apenas como pré-release privada com código-fonte e imagem Docker privada.

| Verificado no host de desenvolvimento | Ainda não verificado |
|---|---|
| Integração real na 0.2.0-beta.1 (**154 verificações, 0 falhas**, 28/12/2026) com PostgreSQL 17.6 + Redis 8.12.2 + FFmpeg 9.1, incluindo **upgrade desde a migração inicial com dados preexistentes** e `migrate diff` sem diferença, PathGuard, traversal, limites de sessão e RBAC (registro anterior da linha 0.1: 137 verificações) | Subida da stack em Docker no host — o build de imagem verde só existe na CI da linha 0.1 (28/12/2026); a CI da tag `v0.2.0-beta.2` rodou ([run 52348418190](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52348418190)) com testes/integração e auditoria verdes, mas build da imagem falhou (compilação web) e o cenário 18 falhou no Linux; na beta.3 o build passou na CI e a **stack de teste subiu no runner Linux** do run de publicação ([run 52363117144](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52363117144)); a subida **no host do usuário** segue sem teste |
| E2E Playwright **11/11 em duas execuções** (Chromium, desktop + celular emulado; segunda com servidor recriado do zero; cobre as **duas interfaces**, permissões de usuário comum e mobile sem rolagem horizontal) | Docker/Linux em runtime: entrypoint, PUID/PGID, healthchecks, SIGTERM, `:ro`, hardlink real; E2E do Content Manager, multi-navegador, aparelho real/iOS, leitor de tela e zoom 200% |
| Persistência de dados após reinício de API e worker (registro 28/12/2026, linha 0.1) | Multi-instância, TLS/proxy real |
| `npm audit` de produção sem críticas; `generate-env` gera segredos adequados | Leitura autenticada da imagem v0.1.0 publicada por outro ambiente e rotação do PAT de pull (publicação v0.1.0 privada feita em 28/12/2026 com confirmação explícita — evento histórico) |

## Boas práticas de implantação

1. **Mantenha o servidor em rede local ou VPN** (WireGuard/Tailscale). Não exponha a 8585 diretamente à internet.
2. Se precisar de TLS/reverse proxy: configure `TRUST_PROXY` com o número exato de proxies; defina `NEXORA_PUBLIC_URL` em `https://...` (liga o cookie `Secure` e o HSTS); libere corpos grandes no proxy (nginx: `client_max_body_size 0; proxy_request_buffering off;`) e aumente timeouts.
3. Gere segredos apenas com `node scripts/generate-env.mjs`; não reutilize senhas, não versione `.env`. Trocar a senha do PostgreSQL exige atualizar também o volume existente (planejamento de migração).
4. **Não exponha as portas internas** de PostgreSQL/Redis (a rede `backend` do Compose já é `internal`); ao fora do Docker, mantenha-os em localhost.
5. Monte mídia com o mínimo de privilégio: usuário `PUID:PGID` (padrão 1000:1000) com acesso apenas às pastas necessárias; `:ro` para bibliotecas somente leitura; o entrypoint não mexe em `/media`.
6. Dimensione `NEXORA_UPLOAD_RESERVE_BYTES` acima do necessário para o banco/Redis continuarem gravando no mesmo disco, e `NEXORA_MAX_UPLOAD_BYTES` de acordo com sua mídia.
7. Faça snapshots regulares **manualmente** (dump do banco + volumes + mídia) enquanto o backup nativo não existe; teste o restore antes de depender dele.
8. Revise `GET /api/admin/sessions` e os registros de auditoria após eventos suspeitos; revogue sessões e troque senhas (o reset pelo admin zera o contador de bloqueio).
9. Monitore os logs do worker (JSON em stdout) — falhas de job com detalhe ficam lá, não na API.
10. Antes de qualquer exposição pública: defina a licença, mantenha a CI verde na versão alvo (verde na `0.2.0-beta.3`, run 52357405215), proteja o Swagger (se decidido), implemente os controles das fases v0.4+ e valide a stack em Docker/Linux no ambiente real.
