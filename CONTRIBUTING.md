# Contribuindo com o Nexora

## Antes de começar

- O Nexora é um repositório **público no GitHub desde 29/12/2026**, pré-1.0 e **sem licença definida** — a publicação não abriu direitos de uso/redistribuição formais (a escolha da licença cabe ao mantenedor). Contribuições seguem combinadas com o mantenedor; **nenhuma publicação adicional (imagens, pacotes npm, deploy) acontece sem autorização explícita**.
- Leia [README.md](README.md) (estado real), [ARCHITECTURE.md](ARCHITECTURE.md), [AGENTS.md](AGENTS.md) (regras para agentes/automação) e [DEVELOPMENT.md](DEVELOPMENT.md) (ambiente e comandos).
- Combina com o mantenedor antes de abrir issues/PRs grandes. A CI em `.github/workflows/` (quality/E2E/docker/audit + publicação gated) **rodou pela primeira vez em 28/12/2026 e passou** (run 52238077854) e está **verde na 0.2.5 publicada** (run 52439880882, commit `536486f`, 29/12/2026); mantenha os checks locais (`lint`, `typecheck`, testes) como barra de qualidade antes de cada push. O projeto preza **escopo pequeno e verificável**.

## Fluxo de contribuição

1. Discussão do escopo e critério de aceite (o que fica "pronto" e como se prova).
2. Branch a partir da base de desenvolvimento.
3. Implementação com testes no mesmo change (unitários; integração/E2E quando o ambiente permitir).
4. `npm run lint && npm run typecheck && npm run build && npm test` — e, havendo PostgreSQL/Redis/FFmpeg de teste, `npm run test:integration` (E2E: `npm run test:e2e`, exige app em execução e estado limpo).
5. Atualização de contratos e docs (ver abaixo) no mesmo commit.
6. Revisão manual do diff; sem commits de `node_modules`, `.env`, mídia ou artefatos.

## Branches e commits

- Nomes curtos e descritivos: `feat/upload-resume`, `fix/inbox-decide`, `docs/api`, `chore/migrations`.
- Commits no imperativo, em português ou inglês coerente com o histórico; um assunto por commit. Referencie a tarefa/módulo quando ajudar (`api: valida offset do tus`).
- Sem force-push em branch compartilhada; rebase é bem-vindo no seu branch antes da revisão.

## Código

- TypeScript estrito (config base na raiz), Node >= 24. Siga o estilo dos arquivos vizinhos; sem reformatar módulos fora do change.
- **Contratos**: toda mudança de resposta/rota atualiza `packages/shared/src/types.ts` **e** `apps/web/src/lib/types.ts`, controllers/DTOs reais, `docs/API.md` e os testes de integração/E2E correspondentes. A fonte da verdade é o controller — não documente rota que não existe.
- **Migrações**: sempre geradas com `npm run prisma:migrate:dev`, aditivas (novas tabelas/colunas com default ou nullable; CHECKs como nos exemplos existentes), versionadas e nunca editadas depois de aplicadas por outra pessoa. Rode `npm run prisma:validate` e teste o upgrade sobre dados existentes.
- **Backend**: rotas passam pelo `AuthGuard` + `@RequirePermissions`; dados de usuário são filtrados por `visibleLibraries`/`visibleItems` no Prisma, nunca só na UI; caminhos de arquivo só via `PathGuard`; erros via `AppError`/envelope padrão.
- **Frontend**: use os componentes de `src/components/ui` (design system); nada de botão morto — se a ação não tem backend, não aparece ou aparece desabilitada com motivo.
- **Idioma**: mensagens de usuário, erros e documentação em pt-BR.

## Testes e qualidade

- Novo comportamento = teste novo (vitest por workspace). Não reduza cobertura existente.
- Testes de integração e E2E **apagam** os recursos apontados por `NEXORA_TEST_DATABASE_URL`/`NEXORA_TEST_REDIS_URL`/`E2E_*` — use ambiente de teste isolado (veja DEVELOPMENT.md).
- Interface: confira telas estreitas e largas, navegação por teclado e o console do navegador nas rotas tocadas.
- Declare na descrição da mudança o que **não** foi possível testar (ex.: Docker/Linux indisponíveis) — nunca afirme validação que não ocorreu.

## Segurança

- Nunca fixe credenciais, tokens ou chaves de API; use `packages/config`/`.env.example` (sem valores reais).
- Não exponha caminhos absolutos, hashes ou dados pessoais em logs de resposta, testes ou documentação.
- Mudanças em auth, sessão, uploads, streaming, ffprobe ou permissões exigem revisão de segurança focada (checklist em SECURITY.md).
- Vulnerabilidade: reporte pelo canal privado do mantenedor (SECURITY.md), nunca por issue pública.

## Privacidade e publicação

- O repositório é público, mas o código **não tem licença**: **não faça publish** de pacotes npm, imagens em registry, novas releases, páginas ou conteúdo em serviços externos sem autorização do mantenedor.
- Não envie trechos do código para serviços externos de IA/análise além do fluxo já acordado com o mantenedor.
- Dados de exemplo em testes são sintéticos e declarados como tal (nada de mídia/catálogo real).

## Licença

A licença do projeto **ainda não foi definida**. Até lá, não adicione arquivos `LICENSE`, cabeçalhos de copyright nem declarações de direitos sobre o seu change — a escolha é do mantenedor. Antes de adicionar ou atualizar dependências, confira [docs/LICENSES.md](docs/LICENSES.md) (resumo das licenças atuais e como auditar) e evite introduzir licenças copyleft sem aprovação explícita.

## Código de conduta (resumo)

Colaboração técnica, respeitosa e direta: critique o código, não a pessoa; assuma boa-fé e pergunte antes de presumir; mantenha discussões no escopo do projeto; não tolerate assédio, discriminação ou vazamento de informações privadas. Conflitos sem resolução vão ao mantenedor.
