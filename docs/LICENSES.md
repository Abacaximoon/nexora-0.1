# Licenças de dependências e atribuições

**Resumo informativo, não parecer jurídico.**

- O **Nexora ainda não tem licença própria definida** — o repositório tornou-se público em 29/12/2026, mas **não há arquivo `LICENSE` na raiz** e a publicação **não alterou a licença** (a escolha cabe ao mantenedor e não deve ser improvisada). Enquanto isso, não há base formal para redistribuir o código do projeto a terceiros.
- As licenças abaixo foram conferidas em 28/12/2026 **lendo o campo `license` dos `package.json` instalados** em `node_modules/` deste repositório (nem todas as versões do lockfile podem valer em outra data — reaudite antes de distribuir).
- Antes de qualquer distribuição (pública ou privada a terceiros), **leia os textos completos** de cada licença envolvida e cumpra as obrigações; na dúvida, consulte um profissional legal.

## Como este projeto distribui código

- A imagem Docker (`infrastructure/docker/Dockerfile`) instala dependências de **produção** (`npm ci --omit=dev`) e empacota `ffmpeg` binário do Debian; o frontend compilado embute bibliotecas JS (inclui as fontes OFL). Histórico (28/12/2026, linha 0.1): uma imagem foi buildada na CI e **publicada como pacote privado** no GHCR; registro histórico posterior (beta.3): imagem no pacote privado do GHCR do projeto (e, no mesmo dia, cópia no público — run 52367134349). A imagem atual (`nexora:0.2.5`) está **disponível localmente via build pelo `compose.yaml`** (via oficial da tag) **e publicada no GHCR público** (`ghcr.io/abacaximoon/nexora:v0.2.5`/`:latest`, digest `sha256:5a4334…b34df`, linux/amd64; run 52443560893, 29/12/2026, autorizada pelo dono; a CI a constrói sem publicar — a publicação é pelo workflow manual). A stack **nunca foi executada** neste ambiente de desenvolvimento (sem Docker no host) — antes de qualquer distribuição, inspecione o container que você construir (ou puxe a imagem pública) e confira as obrigações abaixo.
- Sem a imagem, a aplicação roda a partir do `node_modules` do próprio host.

## Dependências de runtime (diretas, por workspace)

| Workspace | Pacote | Licença (campo `license` verificado) | Obrigação prática típica |
|---|---|---|---|
| api/worker | `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/swagger` | MIT | Preservar aviso de copyright/licença em redistribuições (os textos já vêm no pacote). |
| api/worker | `@nestjs/swagger` (UI servida em `/api/docs`) | A UI empacotada é `swagger-ui-dist` — **Apache-2.0** (verificado) | Apache-2.0: manter aviso + arquivo NOTICE quando redistribuído; não implica marca "Swagger". |
| api/worker | `express`, `helmet`, `cookie-parser`, `class-validator`, `class-transformer`, `argon2`, `bullmq`, `ioredis` | MIT (todos verificados) | Preservar avisos; `argon2` embute a lib argon2 de referência (domínio público/LGPL nos fontes originais — o wrapper npm declara MIT; reconfirmar se for distribuir o binário nativo modificado). |
| api/worker | `reflect-metadata`, `rxjs` | **Apache-2.0** (verificado) | Manter LICENSE/NOTICE em redistribuição; NOTICE do RxJS deve acompanhar se copiado. |
| api/worker (via `@nexora/database`) | `prisma`, `@prisma/client` | **Apache-2.0** (verificado) | Mesmo padrão Apache; o client gerado carrega trechos da licença. |
| api (transitivas notáveis) | `tslib` | 0BSD (verificado) | Atribuição breve; praticamente sem fricção. |
| web | `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `framer-motion`, `tus-js-client`, `@radix-ui/*` (9 pacotes), `@vitejs/plugin-react` | MIT (todos verificados) | Preservar avisos; os bundles JS já carregam cabeçalhos. |
| web | `hls.js` | **Apache-2.0** (verificado) | Incluir aviso/NOTICE se redistribuir o bundle; hoje é carregado sob demanda no frontend. |
| web | `lucide-react` | ISC (verificado) | Preservar aviso de copyright. |
| web (fontes) | `@fontsource-variable/inter`, `@fontsource-variable/manrope` | **OFL-1.1** (verificado no `package.json` de ambos; cada pacote traz o arquivo `LICENSE`) | A **SIL Open Font License 1.1** rege as fontes: podem ser embutidas/distribuídas com o software **desde que o arquivo de licença acompanhe a fonte**, a fonte não seja vendida isolada e marcas registradas não sejam usadas para nomes derivados; modificações da fonte mantêm OFL. Notas de história (fontes de estágios **descartados** do ciclo 0.2.5, **fora do runtime atual**): `@fontsource-variable/newsreader` (redesign "sala de projeção"); `@fontsource/italiana` + `@fontsource-variable/cormorant-garamond` (Minimalista "sala de cinema editorial", rodada 05); **`@fontsource-variable/bricolage-grotesque`** (títulos do catálogo editorial da Beta — removido na rodada 07, quando Beta e Minimalista passaram a ser idênticas). |
| (sem dependências externas) | `@nexora/shared`, `@nexora/config`, `@nexora/media`, `@nexora/catalog` | Internos, privados | — |

## Dependências de desenvolvimento (não vão para a imagem de produção)

O `Dockerfile` roda `npm ci --omit=dev`, então, em princípio, estas não são redistribuídas no artefato final:

| Pacote | Licença (verificada) |
|---|---|
| `typescript`, `@playwright/test` | Apache-2.0 |
| `vite`, `tailwindcss`, `@tailwindcss/vite`, `vitest`, `eslint`, `@eslint/js`, `eslint-plugin-react-hooks`, `globals`, `typescript-eslint`, `jsdom`, `@testing-library/*`, `@types/*`, `tus-js-client` (raiz) | MIT |

**Ressalva:** o `@prisma/client` gerado (produção) depende de binários da engine do Prisma distribuídos sob os termos do próprio projeto Prisma (Apache-2.0 com componentes próprios) — confirme a licença que acompanha a engine na build final.

## FFmpeg / FFprobe (imagem Docker)

- A imagem instala o pacote **`ffmpeg` do Debian bookworm** via apt. A licença efetiva do binário **depende da compilação**: FFmpeg é LGPL 2.1+ na configuração mínima, mas **qualquer build do repositório Debian é compilado com componentes GPL (ex.: x264/x265)**, o que torna o binário resultante **GPL 2.0+** — e cada opção habilitada tem termos próprios.
- **Não afirmamos aqui que a imagem "é LGPL".** Para a build real usada, inspecione `ffmpeg -version` (linha `--enable-*`), `ffmpeg -legal` e a documentação do pacote Debian; ao distribuir a imagem, cumpra as obrigações correspondentes (oferta do código-fonte/contribuições quando GPL/LGPL aplicáveis, textos de licença, renomeação de binários se a LGPL exigir relinking).
- Fora do Docker, o FFmpeg do host do usuário é responsabilidade do usuário. **Nada disto foi validado neste ambiente (Docker não executado).**

## Imagens de contêiner de terceiros (compose.yaml)

| Imagem | O que é | Licença — o que verificar |
|---|---|---|
| `postgres:17-bookworm` | PostgreSQL | O servidor PostgreSQL é distribuído sob a **PostgreSQL License** (estilo BSD, permissiva). Confirme os termos vigentes da tag específica e das bibliotecas do sistema Debian. |
| `redis:7-bookworm` | Redis | **Não declare uma licença única sem conferir a tag exata**: versões antigas do Redis são BSD-3-Clause; a partir de mudanças de 2024 o Redis passou a dual `RSALv2`/`SSPLv1` (e há trilha AGPLv3 para versões posteriores). A licença aplicável é a do `LICENSE.txt` da imagem concreta; **antes de distribuir a imagem composta, verifique os termos vigentes** (incl. restrições de serviço gerenciado de certas licenças). |
| `node:24-bookworm-slim` | Runtime Node.js | Node.js é **MIT**; o sistema base Debian empacota centenas de componentes com licenças diversas (MIT/BSD/GPL...) — a build da imagem deve ser auditada, não presumida. |
| `ubuntu-latest` (runners GitHub) | Apenas execução de CI | Serviço hospedado; rege-se pelos termos do GitHub, sem redistribuição pelo projeto. |

## Como auditar e manter

- Listar o grafo: `npm ls --all` (por workspace); verificar uma licença: `node -e "console.log(require('<pacote>/package.json').license)"` ou ler `node_modules/<pacote>/package.json` (e os arquivos `LICENSE`/`NOTICE` ao lado).
- Ferramentas como `license-checker` ou `npm-licenses` podem ser adicionadas à CI **no futuro** — nenhuma está instalada hoje; **não adicione dependências só para isso sem decisão do mantenedor**.
- **`npm audit` não audita licenças** (audita vulnerabilidades) — os alertas de `audit` documentados em SECURITY.md são independentes deste inventário.
- Reexecute esta auditoria a cada upgrade relevante de dependência e antes de qualquer publicação de imagem.

## Marcas e serviços de terceiros

- **Jellyfin, Plex e Immich** são citados na documentação apenas como referências funcionais de categoria ("como um X da vida"). Nenhum código, arte ou marca deles é incluído neste repositório.
- **TMDB** está integrado desde a **0.2.6** com **credencial pessoal do administrador** (token v4/chave v3) — os termos de uso da API do TMDB correm por conta de quem fornece a chave. A **atribuição obrigatória** está implementada conforme os termos: aviso oficial em inglês, ipsis litteris ("This product uses the TMDB API but is not endorsed or certified by TMDB."), **logo empacotado localmente** no bundle do app (sem fetch em runtime) com link para themoviedb.org, exibido em "Sobre/Créditos" com destaque menor que a marca Nexora. Dados do TMDB (textos/imagens) têm os termos próprios do provedor; as imagens são cacheadas no servidor (`/cache/tmdb`, `/cache/tmdb-preview`) como dado derivado. **AniList** segue **não integrado**; quando for, cumprir seus termos de cache/atribuição.
- **TVmaze** (integração desde a **0.2.7**): **sem chave/credencial**; dados e imagens do provedor são usados conforme suas docs oficiais, com **licença CC BY-SA 4.0** e atribuição exibida **sempre** na obra ("Dados e imagens: TVmaze" + link da licença); links gerados só apontam para `tvmaze.com`/`creativecommons.org`; imagens cacheadas no servidor (`/cache/tvmaze`, `/cache/tvmaze-preview`) como dado derivado.
- Logos e nomes de terceiros pertencem aos seus titulares; este resumo não concede direitos sobre eles.

## Itens que não foi possível confirmar apenas lendo os pacotes instalados

- Os textos completos das licenças de **todas as dependências transitivas** dos pacotes npm (inventário acima = diretas + transitivas notáveis verificadas no arquivo).
- A configuração de licença do binário FFmpeg que a imagem produziria (exige `docker build`, não executado neste ambiente).
- A licença exata embarcada nas imagens `postgres`/`redis`/`node` do Docker Hub (varia por digest da tag; exige inspecionar a imagem).
- Termos finais de distribuição do Redis para a versão exata do compose (consulte os termos vigentes da tag usada).
