#!/bin/sh
# Banco e anexos num pacote só. Primeiro o dump, depois a pasta: arquivo a mais
# é inofensivo, anexo sem arquivo não é.
set -eu
umask 077

: "${BACKUP_RETENCAO_DIAS:=30}"
case "$BACKUP_RETENCAO_DIAS" in
  '' | *[!0-9]* | 0) echo 'BACKUP_RETENCAO_DIAS deve ser um inteiro positivo.' >&2; exit 1 ;;
esac

carimbo=$(date -u +%Y%m%dT%H%M%SZ)
pacote="/backups/pidge-$carimbo.tar"
trabalho=$(mktemp -d /backups/.em-andamento-XXXXXX)
trap 'rm -rf "$trabalho"' EXIT
trap 'exit 1' INT TERM

pg_dump --format=custom --file="$trabalho/banco.dump"
pg_restore --list "$trabalho/banco.dump" > /dev/null

# Um anexo pode ser apagado pela rotina enquanto o tar lê a pasta. Se isso
# acontecer o backup falha, e é para falhar: melhor repetir que guardar incerto.
tar -C /uploads -czf "$trabalho/uploads.tar.gz" .
tar -tzf "$trabalho/uploads.tar.gz" > /dev/null

(cd "$trabalho" && sha256sum banco.dump uploads.tar.gz > SHA256SUMS)
tar -C "$trabalho" -cf "$trabalho/pacote" banco.dump uploads.tar.gz SHA256SUMS

# Renomear é atômico: nunca existe um pacote pela metade com nome de pronto.
mv "$trabalho/pacote" "$pacote"
echo "Backup pronto: $(basename "$pacote") ($(du -h "$pacote" | cut -f1))"

# Só depois do novo estar pronto: um backup que falha não apaga os antigos.
find /backups -maxdepth 1 -type f -name 'pidge-*.tar' \
  -mtime "+$BACKUP_RETENCAO_DIAS" -print -exec rm -f {} \;
