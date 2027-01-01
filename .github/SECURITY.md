# Segurança

## Relatar uma falha

Não abra uma issue pública. No GitHub, use **Security > Report a vulnerability**, se a opção estiver disponível, ou fale em particular com o dono do repositório. Informe a versão, a rota ou o arquivo afetado, os passos para reproduzir e o impacto. Não teste em servidores de outras pessoas.

Correções saem na versão mais recente. Versões anteriores não recebem correção.

## Para que rede o Nexora foi feito

Rede local ou VPN. Ele não foi feito para ficar exposto à internet.

- O acesso padrão é por HTTP, sem criptografia. Quem controla ou escuta a rede pode capturar senhas e sessões. O `compose.https.yaml` ativa HTTPS ([como usar](../docs/DOCKER.md#https-na-rede-local)).
- No Docker, a porta 8585 atende a rede local. Para restringir à própria máquina, use `NEXORA_BIND_ADDRESS=127.0.0.1`. PostgreSQL e Redis não são publicados.

## Como o Nexora se protege

### Primeiro acesso

- Quando a API escuta fora do loopback, a configuração inicial exige um código aleatório escrito no log do servidor. Ele muda a cada início e deixa de existir quando a configuração termina. `NEXORA_SETUP_CODE` define um fixo; `off` dispensa.
- Só uma configuração pode ser concluída, mesmo com pedidos simultâneos.
- "Pular configuração", para testes, vem desligado em produção e também exige o código.

### Contas e sessões

- Senhas com Argon2id (64 MiB, 3 iterações), de 10 a 128 caracteres.
- O navegador recebe um cookie `HttpOnly` e `SameSite=Lax`; o banco guarda só o hash do token. Com HTTPS, o cookie também é `Secure`.
- Cada pessoa troca a própria senha, vê os aparelhos conectados e os desconecta. Trocar a senha encerra as outras sessões.
- Erros de senha bloqueiam a conta por 1, 5 e 15 minutos. Um endereço que já entrou na conta passa pelo bloqueio se acertar a senha, para que ninguém deixe o dono de fora errando de propósito. Há também um limite de 20 tentativas por endereço a cada 15 minutos.
- Pedidos que alteram dados são recusados quando vêm de outro site.

### Permissões

- Toda rota declara a permissão que exige. Bibliotecas fora do alcance da pessoa respondem como inexistentes.
- Ninguém concede uma permissão que não tem, e o último administrador não pode ser removido.
- `media.download` libera o arquivo original como anexo. Quem tem só `playback.watch` não vê o botão, mas o navegador recebe o vídeo para reproduzi-lo: a permissão não impede cópia.

### Arquivos e processamento

- Caminhos vêm do banco e são conferidos a cada acesso contra as pastas permitidas, inclusive depois de resolver links.
- FFmpeg e FFprobe rodam sem shell, sem acesso a rede ou playlists, com tempo máximo.
- No Docker, o app e o processamento não rodam como root. O banco e a fila ficam no mesmo contêiner, sem porta na rede: o PostgreSQL só atende pelo socket interno, sem senha, e o Redis só em `127.0.0.1`. Um invasor que executasse código no app teria acesso total ao banco. O contêiner só recebe as permissões do Linux que o início usa e tem limite de memória e de processos, somados para tudo que roda nele.
- Cada pessoa tem um limite de envio por dia, e o Nexora sempre deixa uma reserva de espaço livre no disco.

### Navegador e rede

- A política de conteúdo (CSP) só aceita scripts, imagens e conexões do próprio servidor, e impede que o Nexora seja aberto dentro de outro site.
- A documentação da API (`/api/docs`) fica desligada em produção; `NEXORA_API_DOCS=true` a liga, sem login.
- O Nexora só consulta provedores de metadados com autorização, em uma lista fixa de endereços. A credencial do TMDB é cifrada no banco com uma chave guardada em `/config`.

## Limitações conhecidas

- Sem autenticação em dois fatores, controle parental, criptografia dos dados em disco e cópia de segurança agendada (há [scripts manuais](../docs/DOCKER.md#backup-e-restauração)).
- Os limites de tentativas ficam na memória: rode uma única instância da API.
- `TRUST_PROXY` precisa ser o número real de proxies. Com um valor maior, dá para forjar o endereço; com `0` atrás de um proxy, todos dividem o mesmo limite.
- No Docker Desktop, todos os aparelhos podem aparecer com o mesmo endereço e, assim, dividir o limite de tentativas.
- `npm audit` de produção: 5 alertas (3 altos, 2 moderados) nas cadeias do Prisma CLI e do BullMQ. As correções exigem trocar a versão principal das duas bibliotecas. Nenhum dos pacotes recebe dados enviados por usuários no uso que o Nexora faz deles.
