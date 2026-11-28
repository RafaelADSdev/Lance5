#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export LC_ALL=C

readonly ROOT=/srv/resenha-draft
readonly RELEASES="$ROOT/releases"
readonly SHARED="$ROOT/shared"
readonly APP=resenha-draft
readonly CANDIDATE="$APP-preflight"
readonly BACKUP="$APP-before-deploy"
readonly NETWORK=vercuno-public
readonly NODE_IMAGE=node:24-alpine
readonly GIT_URL=https://github.com/RafaelADSdev/camp.git
readonly MAX_ARCHIVE=8388608
readonly HEADER_PATTERN='^([0-9a-f]{40}) ([0-9a-f]{64})$'

fail() {
  printf 'Resenha Draft: %s\n' "$*" >&2
  exit 1
}

container_exists() {
  docker container inspect "$1" >/dev/null 2>&1
}

container_revision() {
  docker container inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1"
}

healthy() {
  timeout 4s docker exec "$1" node --input-type=module -e '
    const revision = process.argv[1];
    const origin = "http://127.0.0.1:4173";
    try {
      const [health, home] = await Promise.all([
        fetch(origin + "/api/health", { signal: AbortSignal.timeout(2200) }),
        fetch(origin + "/", { signal: AbortSignal.timeout(2200) }),
      ]);
      const body = await health.json();
      if (!health.ok || body.status !== "ok" || body.revision !== revision ||
          !home.ok || !(await home.text()).includes("id=\"root\"")) process.exit(1);
    } catch { process.exit(1); }
  ' "$2" >/dev/null 2>&1
}

await_health() {
  local attempt
  for ((attempt = 0; attempt < 16; attempt++)); do
    if healthy "$1" "$2"; then return 0; fi
    sleep 1
  done
  return 1
}

main_revision() {
  local row
  row="$(timeout 20s git ls-remote --exit-code --refs "$GIT_URL" refs/heads/main)" || return 1
  [[ "$row" =~ ^([0-9a-f]{40})$'\t'refs/heads/main$ ]] || return 1
  printf '%s\n' "${BASH_REMATCH[1]}"
}

is_current_main() {
  local main
  main="$(main_revision)" || fail "não foi possível verificar a revisão da main no GitHub."
  if [[ "$revision" != "$main" ]]; then
    printf 'A revisão %s passou a ser anterior à main (%s). Deploy ignorado.\n' "$revision" "$main"
    exit 0
  fi
}

[[ "$EUID" -eq 0 ]] || fail "execute pelo comando dedicado do servidor."
[[ -f "$SHARED/.env" && -d "$SHARED/data" ]] || fail "prepare shared/.env e shared/data primeiro."
install -d -m 0755 -- "$RELEASES"

IFS= read -r -n 106 -t 15 header || fail "cabeçalho de deploy ausente."
[[ "$header" =~ $HEADER_PATTERN ]] || fail "cabeçalho de deploy inválido."
revision="${BASH_REMATCH[1]}"
expected_archive_hash="${BASH_REMATCH[2]}"
archive="$(mktemp -- "$ROOT/.release.XXXXXX")"
stage=''
candidate_started=0
switch_started=0
old_exists=0
old_moved=0
old_running=0
old_revision=''
deployed=0

resume_previous() {
  (( old_running )) || return 0
  docker start "$APP" >/dev/null || return 1
  [[ "$old_revision" =~ ^[0-9a-f]{40}$ ]] || return 0
  await_health "$APP" "$old_revision"
}

cleanup() {
  local status=$?
  trap - EXIT HUP INT TERM
  if (( candidate_started )); then docker rm -f "$CANDIDATE" >/dev/null 2>&1 || true; fi
  if (( switch_started && !deployed )); then
    if (( old_moved )); then
      if container_exists "$APP"; then docker rm -f "$APP" >/dev/null || true; fi
      if docker rename "$BACKUP" "$APP" && resume_previous; then
        printf 'A instância anterior foi restaurada.\n' >&2
      else
        printf 'Falha ao restaurar %s. Inspecione %s.\n' "$APP" "$BACKUP" >&2
      fi
    elif (( old_exists )); then
      resume_previous || printf 'Falha ao restabelecer a saúde de %s.\n' "$APP" >&2
    elif container_exists "$APP"; then
      docker rm -f "$APP" >/dev/null 2>&1 || true
    fi
  fi
  rm -f -- "$archive"
  if [[ "$stage" == "$RELEASES"/.stage.* ]]; then rm -rf -- "$stage"; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

timeout 90s head -c "$((MAX_ARCHIVE + 1))" > "$archive" || fail "recebimento do arquivo interrompido."
archive_size="$(stat -c %s -- "$archive")"
(( archive_size > 0 && archive_size <= MAX_ARCHIVE )) || fail "tamanho de arquivo inválido."
archive_hash="$(sha256sum "$archive" | cut -d ' ' -f 1)"
[[ "$archive_hash" == "$expected_archive_hash" ]] || fail "a soma do arquivo recebido não confere."

exec 9>"$ROOT/deploy.lock"
flock -w 120 9 || fail "outro deploy manteve o bloqueio por mais de 120 segundos."
is_current_main

if container_exists "$CANDIDATE"; then docker rm -f "$CANDIDATE" >/dev/null; fi
if container_exists "$BACKUP"; then
  if container_exists "$APP" && healthy "$APP" "$(container_revision "$APP")"; then
    docker rm "$BACKUP" >/dev/null
  else
    if container_exists "$APP"; then docker rm -f "$APP" >/dev/null; fi
    docker rename "$BACKUP" "$APP"
    docker start "$APP" >/dev/null
  fi
fi

if container_exists "$APP" && [[ "$(container_revision "$APP")" == "$revision" ]] && healthy "$APP" "$revision"; then
  printf 'A revisão %s já está publicada e saudável.\n' "$revision"
  exit 0
fi

release="$RELEASES/$revision-$archive_hash"
if [[ ! -d "$release" ]]; then
  stage="$(mktemp -d -- "$RELEASES/.stage.XXXXXX")"
  (
    ulimit -v 98304
    timeout 25s python3 - "$archive" "$stage" <<'PY'
import pathlib
import shutil
import sys
import tarfile

archive, destination = sys.argv[1:]
root = pathlib.Path(destination)
allowed_dirs = {"dist", "server"}
manifests = {"package.json", "package-lock.json"}
required = manifests | {"dist/index.html", "server/index.mjs"}
seen = set()
total = 0

with tarfile.open(archive, "r:gz") as artifact:
    for member in artifact:
        parts = member.name.rstrip("/").split("/")
        name = "/".join(parts)
        if (
            name in seen
            or len(seen) >= 1200
            or len(name) > 350
            or any(part in {"", ".", ".."} or part.startswith(".") for part in parts)
            or (parts[0] not in allowed_dirs and name not in manifests)
            or (name in manifests and not member.isfile())
            or (len(parts) == 1 and name in allowed_dirs and not member.isdir())
            or not (member.isfile() or member.isdir())
        ):
            sys.exit("A versão contém um caminho ou tipo de arquivo inválido.")
        seen.add(name)
        output = root.joinpath(*parts)
        if member.isdir():
            output.mkdir(parents=True, exist_ok=True)
            continue
        total += member.size
        if member.size < 0 or total > 32 * 1024 * 1024:
            sys.exit("A versão excede o limite de extração.")
        output.parent.mkdir(parents=True, exist_ok=True)
        with artifact.extractfile(member) as source, output.open("xb") as target:
            shutil.copyfileobj(source, target)

if not all((root / name).is_file() for name in required):
    sys.exit("A versão não contém os arquivos de execução.")
for entry in root.rglob("*"):
    entry.chmod(0o755 if entry.is_dir() else 0o644)
root.chmod(0o755)
PY
  )
  mv -- "$stage" "$release"
  stage=''
fi

docker image inspect "$NODE_IMAGE" >/dev/null 2>&1 || docker pull "$NODE_IMAGE" >/dev/null
docker network inspect "$NETWORK" >/dev/null || fail "rede Docker $NETWORK ausente."

runtime=(
  --detach --init --user 1000:1000 --read-only
  --cap-drop ALL --security-opt no-new-privileges
  --workdir /app
  --mount "type=bind,source=$release,target=/app,readonly"
  --env HOST=0.0.0.0 --env PORT=4173 --env NODE_ENV=production
  --env "DEPLOY_REVISION=$revision"
  --label "org.opencontainers.image.revision=$revision"
)

candidate_started=1
docker run --name "$CANDIDATE" --network none \
  --tmpfs /tmp:rw,noexec,nosuid,size=16m,mode=1777 \
  --env-file "$SHARED/.env" --env ROOM_DATA_DIR=/tmp/resenha \
  "${runtime[@]}" "$NODE_IMAGE" node server/index.mjs >/dev/null
await_health "$CANDIDATE" "$revision" || fail "a versão candidata não passou pela verificação de saúde."
docker rm -f "$CANDIDATE" >/dev/null
candidate_started=0
is_current_main

# A instância anterior libera o diretório gravável antes de iniciar a próxima.
switch_started=1
if container_exists "$APP"; then
  old_exists=1
  old_revision="$(container_revision "$APP")"
  if [[ "$(docker container inspect --format '{{.State.Running}}' "$APP")" == true ]]; then
    old_running=1
    docker stop --time 10 "$APP" >/dev/null
  fi
  docker rename "$APP" "$BACKUP"
  old_moved=1
fi

docker run --name "$APP" --restart unless-stopped --network "$NETWORK" \
  --env-file "$SHARED/.env" --env ROOM_DATA_DIR=/data \
  --mount "type=bind,source=$SHARED/data,target=/data" \
  "${runtime[@]}" "$NODE_IMAGE" node server/index.mjs >/dev/null
await_health "$APP" "$revision" || fail "a instância de produção não ficou saudável."
deployed=1

if (( old_moved )); then
  docker rm "$BACKUP" >/dev/null || printf 'A remoção do contêiner anterior será retomada no próximo deploy.\n' >&2
fi
printf 'A revisão %s está saudável na produção.\n' "$revision"
