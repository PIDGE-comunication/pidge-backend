#!/bin/sh
# Partida da API no Render.
#
# O disco persistente dos anexos é montado na hora de subir o container, e a
# documentação do Render não diz de quem é a pasta montada. Então a imagem
# começa como root, garante que o usuário `node` possa gravar no disco e só
# depois desce para ele: a API nunca roda como root.
set -eu

pasta="${UPLOADS_DIR:?defina UPLOADS_DIR}"

if [ "$(id -u)" = 0 ]; then
  mkdir -p "$pasta"
  chown node:node "$pasta"
  exec setpriv --reuid=node --regid=node --init-groups node dist/main.js
fi

exec node dist/main.js
