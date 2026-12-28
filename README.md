# Nexora

> **Projeto em andamento.** A versão 0.1.0 é destinada a testes. Ainda estamos desenvolvendo e validando recursos, e a instalação pode mudar nas próximas versões.

O Nexora é um servidor pessoal de filmes, séries e vídeos. Você guarda os arquivos no seu próprio servidor e usa o navegador para organizar a biblioteca, assistir e continuar de onde parou.

**v0.1.0 · Versão privada para testes** — [Compose para o Dockge](docker-compose.yml) · [Guia de instalação](docs/DOCKER.md)

## O que já dá para fazer

- Criar contas e escolher quem pode acessar cada biblioteca.
- Importar pastas existentes ou enviar vídeos pelo navegador, com pausa e retomada.
- Revisar títulos e episódios na Caixa de Entrada antes de adicioná-los ao catálogo.
- Buscar vídeos, favoritar, criar uma lista pessoal e acompanhar o histórico.
- Assistir com legendas externas SRT/VTT e salvar o progresso por usuário.
- Acompanhar armazenamento, sessões e processamento no painel administrativo.

## Testar no Dockge

A [imagem privada](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52238662305) `ghcr.io/abacaximoon/nexora-0.1:v0.1.0` já está publicada. Não é necessário copiar o código nem compilar no servidor.

1. Autentique o ambiente que faz o download no Dockge em `ghcr.io` com um token clássico do GitHub com `read:packages`. Não cole o token no Compose nem no `.env`.
2. Crie a stack `nexora` e cole o [docker-compose.yml completo](docker-compose.yml). Não use o arquivo `.dev.yml`.
3. No `.env` da stack, defina `POSTGRES_PASSWORD` e `REDIS_PASSWORD` com duas senhas aleatórias diferentes, de 64 caracteres hexadecimais cada.
4. Prepare a pasta `./media` da stack com permissão de escrita para UID/GID `1000:1000`. Para testar, use uma pasta vazia, separada da biblioteca principal.
5. Clique em **Deploy** e abra `http://IP-DO-SERVIDOR:8585` em uma rede de confiança. A primeira pessoa a concluir o assistente vira administradora. Escolha `/media` como armazenamento.

## Limitações conhecidas

- **Use apenas em rede de confiança.** A auditoria da v0.1.0 apontou 4 alertas altos e 3 moderados nas dependências de produção. A CI bloqueia apenas alertas críticos de produção.
- **Sem transcodificação/remux/HLS**: só Direct Play. MKV/HEVC e contêineres que o navegador não decodifica podem não tocar.
- Sem geração de pôsteres/miniaturas e sem provedores externos de metadados (TMDB/AniList); sem troca de faixa de áudio incorporada e capítulos na UI do player.
- Sem backup/restauração (rotina manual descrita em [docs/DOCKER.md](docs/DOCKER.md)), sem salas sincronizadas/WebSocket (o frontend faz polling), sem controle parental, 2FA, notificações e apps de TV.
- **Execute uma única instância da API**: as travas de upload e da Caixa de Entrada são em memória.
- Retomar upload após recarregar a página exige reselecionar o arquivo.
- A [CI da v0.1.0](https://github.com/Abacaximoon/nexora-0.1/actions/runs/52238077854) passou nos testes de integração e navegador, na validação do Compose e na construção e inspeção da imagem. A instalação completa no Dockge/Proxmox ainda não foi testada.
- O projeto é privado e ainda não tem licença de distribuição pública.

## Documentação

- [docs/DOCKER.md](docs/DOCKER.md) — operação com Docker/Dockge | [docs/API.md](docs/API.md) — endpoints
- [ARCHITECTURE.md](ARCHITECTURE.md) — arquitetura e fluxos reais | [DEVELOPMENT.md](DEVELOPMENT.md) — ambiente e comandos
- [TASKS.md](TASKS.md) — status detalhado | [ROADMAP.md](ROADMAP.md) — fases | [CHANGELOG.md](CHANGELOG.md) — histórico
- [SECURITY.md](SECURITY.md) — modelo de segurança | [docs/LICENSES.md](docs/LICENSES.md) — licenças de dependências
- [AGENTS.md](AGENTS.md) — convenções para agentes | [CONTRIBUTING.md](CONTRIBUTING.md) — contribuição
