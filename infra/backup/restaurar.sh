#!/bin/sh
# SUBSTITUI o banco e os anexos pelo conteúdo de um pacote. Pare a API antes.
#
#   docker compose ... run --rm restaurar pidge-AAAAMMDDTHHMMSSZ.tar SUBSTITUIR
set -eu

nome=${1:-}
case "$nome" in
  pidge-*.tar) ;;
  *) echo 'Uso: restaurar pidge-<data>.tar SUBSTITUIR' >&2; exit 1 ;;
esac
case "$nome" in */*) echo 'Informe só o nome do pacote.' >&2; exit 1 ;; esac

if [ "${2:-}" != 'SUBSTITUIR' ]; then
  echo 'Isto apaga o banco e os anexos atuais. Para confirmar, acrescente SUBSTITUIR.' >&2
  exit 1
fi

trabalho=$(mktemp -d)
trap 'rm -rf "$trabalho"' EXIT

# Confere tudo antes de apagar qualquer coisa.
tar -C "$trabalho" -xf "/backups/$nome"
(cd "$trabalho" && sha256sum -c SHA256SUMS)
pg_restore --list "$trabalho/banco.dump" > /dev/null
tar -tzf "$trabalho/uploads.tar.gz" > /dev/null

conexoes=$(psql -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()")
if [ "$conexoes" != '0' ]; then
  echo "Há $conexoes conexão(ões) abertas no banco. Pare a API antes de restaurar." >&2
  exit 1
fi

# Esquema recriado do zero, numa transação: tabela que só existe no banco atual
# não sobrevive, e falha no meio desfaz tudo.
{
  echo 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
  # O dump pode trazer o próprio CREATE SCHEMA public; ele já existe aqui.
  pg_restore --no-owner --no-privileges --file=- "$trabalho/banco.dump" \
    | sed '/^CREATE SCHEMA public;$/d'
} > "$trabalho/banco.sql"
psql --quiet --single-transaction -v ON_ERROR_STOP=1 -f "$trabalho/banco.sql" > /dev/null

find /uploads -mindepth 1 -maxdepth 1 -exec rm -rf {} +
tar -C /uploads -xzpf "$trabalho/uploads.tar.gz"

echo "Restaurado de $nome. Rode agora o conferir-uploads e depois suba a API."
