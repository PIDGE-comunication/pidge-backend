# Implantação em produção

VPS Linux com Docker Compose: API, Postgres e Caddy (HTTPS automático). Só o
Caddy publica porta.

## 1. Preparar

1. Instale Docker com o plugin Compose (2.24 ou mais novo) e libere só as portas
   22, 80 e 443 no firewall.
2. Aponte o DNS do domínio para a VPS. Sem isso o Caddy não emite certificado.
3. Clone o repositório e preencha o ambiente:

```bash
cp .env.producao.example .env.producao
chmod 600 .env.producao
sudo install -d -m 700 /var/backups/pidge
```

## 2. Subir e atualizar

O mesmo comando serve para os dois. As migrations rodam antes; se falharem, a
API nova não sobe. **Faça backup antes de atualizar.**

```bash
alias pidge='docker compose -f docker-compose.producao.yml --env-file .env.producao'
pidge up -d --build
curl https://SEU-DOMINIO/api/v1/saude     # {"status":"OK","banco":true}
```

> ⚠️ **Não rode o seed em produção.** Ele cria contas com senha publicada no
> README.

Numa instalação nova, crie o primeiro Super Admin. A senha provisória aparece
uma vez só e tem de ser trocada no primeiro acesso:

```bash
pidge run --rm migracao pnpm super-admin:criar "Nome Completo" email@exemplo.com
```

## 3. Backup

Cada pacote leva banco e anexos juntos, com soma de verificação.

```bash
pidge run --rm backup
```

Agende no cron da VPS (`crontab -e` do root, caminho ajustado):

```cron
0 3 * * * cd /opt/pidge && docker compose -f docker-compose.producao.yml --env-file .env.producao run --rm -T backup >> /var/log/pidge-backup.log 2>&1
```

Pacotes com mais de `BACKUP_RETENCAO_DIAS` são apagados, e só depois de um
backup novo dar certo.

**Copie `/var/backups/pidge` para fora da máquina.** Backup no mesmo disco queima
junto com ele. Os pacotes têm dados pessoais de alunos e não são cifrados.

Guarde também uma cópia do `.env.producao` em lugar seguro: ele não está no
backup.

## 4. Restaurar

Substitui o banco **e** os anexos. Nada é apagado antes de o pacote ser
conferido, e o script recusa se a API estiver no ar.

```bash
pidge stop api
pidge run --rm restaurar pidge-AAAAMMDDTHHMMSSZ.tar SUBSTITUIR
pidge run --rm conferir-uploads
pidge up -d
```

Teste a restauração uma vez em outra máquina antes de depender dela.

## 5. Limites

- **Uma instância só da API.** O limite de tentativas fica em memória, os anexos
  em disco e a rotina de hora em hora supõe uma instância.
- **`PROXIES_CONFIAVEIS` é 1, o Caddy.** Se entrar outro proxy na frente
  (Cloudflare, por exemplo), ajuste este número *e* o `trusted_proxies` do
  Caddy. Errado para menos, a escola inteira vira um IP só; para mais, o
  cliente escolhe o próprio IP.
