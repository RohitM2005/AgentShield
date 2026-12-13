#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(mktemp -d "${RUNNER_TEMP:?}/agentshield-render-ci.XXXXXXXX")
network="agentshield-ci-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
app="$network-app"
db="$network-db"
image="$network-image"
pg_image="postgres:16.16-bookworm@sha256:d755a91aff87574a57060f86ecc0d55f83ccb51ceec6ec6f904c1210d018d998"
diagnostics=deploy/render/ci/startup_diagnostics.py

cpu_snapshot() {
    if [[ -n "${cgroup_dir:-}" && -r "$cgroup_dir/cpu.stat" ]]; then
        awk '$1 ~ /^(usage_usec|nr_periods|nr_throttled|throttled_usec)$/ && $2 ~ /^[0-9]+$/ {
            printf "%s=%s ", $1, $2
        } END {print ""}' "$cgroup_dir/cpu.stat"
    fi
}

bootstrap_admin_status() {
    local state
    # Compare only the fixed bootstrap ADMIN identifier on the isolated CI database.
    state=$(timeout 5s docker exec "$db" psql -X -Atq -v ON_ERROR_STOP=1 -U ci_owner -d agentshield -c \
        "SELECT CASE
            WHEN EXISTS (SELECT 1 FROM users WHERE id = '11111111-1111-4111-8111-111111111111' AND role = 'ADMIN' AND enabled)
                THEN 'present and enabled'
            WHEN EXISTS (SELECT 1 FROM users WHERE id = '11111111-1111-4111-8111-111111111111')
                THEN 'present with unexpected role or disabled'
            ELSE 'absent' END;" 2>/dev/null) || state=unavailable
    case "$state" in
        'present and enabled'|'present with unexpected role or disabled'|absent) ;;
        *) state=unavailable ;;
    esac
    printf 'Bootstrap ADMIN %s, %s seconds after launch: %s\n' "$1" "$((SECONDS - app_started))" "$state"
}

startup_diagnostics() {
    printf 'Seconds since application container launch: %s\n' "$((SECONDS - app_started))"
    docker inspect --format 'Application state={{.State.Status}} exit={{.State.ExitCode}} OOMKilled={{.State.OOMKilled}}{{if .State.Health}} health={{.State.Health.Status}}{{end}}' "$app" || true
    if [[ -n "${cgroup_dir:-}" && -r "$cgroup_dir/memory.peak" ]]; then
        printf 'Peak bytes before diagnostic probes: %s\n' "$(cat "$cgroup_dir/memory.peak")"
    fi
    printf 'CPU counters at startup and failure, before diagnostic probes:\n  start: %s\n  failure: %s\n' \
        "${startup_cpu:-unavailable}" "$(cpu_snapshot)"
    bootstrap_admin_status 'at failure'
    printf 'Docker health-check history (timestamps and exit codes only):\n'
    docker inspect --format '{{if .State.Health}}{{range .State.Health.Log}}{{.Start}} to {{.End}} exit={{.ExitCode}}{{println}}{{end}}{{end}}' "$app" || true
    printf 'Application startup events (allowlisted):\n'
    timeout 5s docker logs --timestamps --tail 200 "$app" 2>&1 | python3 "$diagnostics" --logs || true
    printf 'PostgreSQL startup events (allowlisted):\n'
    timeout 5s docker logs --timestamps --tail 100 "$db" 2>&1 | python3 "$diagnostics" --logs || true
    if [[ $(docker inspect --format '{{.State.Running}}' "$app") == true ]]; then
        timeout 15s docker exec -i "$app" python -B - --services < "$diagnostics" 2>/dev/null \
            || echo 'Application service snapshot unavailable.'
    fi
    if timeout 5s docker exec "$db" pg_isready -q -h 127.0.0.1 -U ci_owner -d postgres; then
        echo 'PostgreSQL TCP: accepting connections'
    else
        echo 'PostgreSQL TCP: not ready or unavailable'
    fi
}

cleanup() {
    status=$?
    if (( status != 0 )) && docker inspect "$app" >/dev/null 2>&1; then
        startup_diagnostics || true
    fi
    docker rm -fv "$app" "$db" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
    if [[ "$root" == "$RUNNER_TEMP"/agentshield-render-ci.* && -d "$root" ]]; then
        sudo rm -rf -- "$root"
    fi
}
trap cleanup EXIT

docker build --platform linux/amd64 -t "$image" .
docker pull --platform linux/amd64 "$pg_image"
docker network create --internal "$network" >/dev/null

mkdir "$root/server" "$root/client"
timeout 30s openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
    -subj '/CN=AgentShield isolated CI CA' \
    -keyout "$root/ca.key" -out "$root/ca.crt" >/dev/null 2>&1
timeout 30s openssl req -new -newkey rsa:2048 -nodes -subj '/CN=pg-ci.neon.tech' \
    -keyout "$root/server/server.key" -out "$root/server.csr" >/dev/null 2>&1
printf '%s\n' 'subjectAltName=DNS:pg-ci.neon.tech' 'extendedKeyUsage=serverAuth' > "$root/server.ext"
openssl x509 -req -in "$root/server.csr" -CA "$root/ca.crt" -CAkey "$root/ca.key" \
    -CAcreateserial -days 1 -extfile "$root/server.ext" -out "$root/server/server.crt" >/dev/null 2>&1
keytool -importcert -noprompt -alias isolated-postgres-ci -file "$root/ca.crt" \
    -keystore "$root/client/jssecacerts" -storetype JKS -storepass changeit >/dev/null 2>&1
chmod 644 "$root/client/jssecacerts"
pg_uid=$(docker run --rm --network none --entrypoint id "$pg_image" -u postgres)
pg_gid=$(docker run --rm --network none --entrypoint id "$pg_image" -g postgres)
sudo chown -R "$pg_uid:$pg_gid" "$root/server"

python3 deploy/render/ci/fixtures.py "$root"
docker run -d --name "$db" --network "$network" --network-alias pg-ci.neon.tech \
    --env-file "$root/db.env" --mount "type=bind,src=$root/server,dst=/ci-tls,readonly" \
    "$pg_image" -c ssl=on -c ssl_cert_file=/ci-tls/server.crt -c ssl_key_file=/ci-tls/server.key >/dev/null

# Wait for TCP, not the initdb phase's temporary Unix-socket-only server.
pg_ready=false
for _ in $(seq 1 45); do
    if docker exec "$db" pg_isready -q -h 127.0.0.1 -U ci_owner -d postgres; then
        pg_ready=true
        break
    fi
    sleep 1
done
[[ "$pg_ready" == true ]] || { echo 'Isolated PostgreSQL did not become ready.' >&2; exit 1; }
if ! docker exec -i "$db" psql -X -q -v ON_ERROR_STOP=1 -U ci_owner -d postgres \
    < "$root/provision.sql" >"$root/private-db-diagnostic.log" 2>&1; then
    echo 'Isolated PostgreSQL fixture provisioning failed.' >&2
    exit 1
fi

app_started=$SECONDS
docker run -d --name "$app" --network "$network" --network-alias gateway \
    --cpus 0.1 --memory 512m --memory-swap 512m \
    --env-file "$root/app.env" \
    --mount "type=bind,src=$root/client/jssecacerts,dst=/opt/java/openjdk/lib/security/jssecacerts,readonly" \
    "$image" >/dev/null

pid=$(docker inspect --format '{{.State.Pid}}' "$app")
cgroup=$(awk -F: '$1 == "0" {print $3}' "/proc/$pid/cgroup")
[[ "$cgroup" == /* && "$cgroup" != / ]] || { echo 'Container cgroup v2 unavailable.' >&2; exit 1; }
cgroup_dir="/sys/fs/cgroup$cgroup"
[[ $(cat "$cgroup_dir/memory.max") == 536870912 && $(cat "$cgroup_dir/memory.swap.max") == 0 ]]
awk '{exit !($1 != "max" && $1 * 10 == $2)}' "$cgroup_dir/cpu.max"
echo 'Verified live cgroup limits: 512 MiB, no swap, 0.1 CPU.'
startup_cpu=$(cpu_snapshot)

# Run the probe in a separate container so it does not count against the application cgroup.
probe() {
    docker run --rm --network "$network" --env-file "$root/probe.env" \
        --mount "type=bind,src=$PWD/deploy/render/ci/probe.py,dst=/probe.py,readonly" \
        --entrypoint python "$image" /probe.py "$@"
}
probe --ready
printf 'Seconds since application container launch at readiness: %s\n' "$((SECONDS - app_started))"
printf 'CPU counters at startup and readiness:\n  start: %s\n  ready: %s\n' \
    "${startup_cpu:-unavailable}" "$(cpu_snapshot)"
if ! docker exec -i "$db" psql -X -q -v ON_ERROR_STOP=1 -U ci_owner -d agentshield \
    < "$root/agents.sql" >"$root/private-db-diagnostic.log" 2>&1; then
    echo 'Isolated agent fixture provisioning failed.' >&2
    exit 1
fi
bootstrap_admin_status 'before authenticated checks'
probe

result=$(docker exec "$db" psql -X -Atq -v ON_ERROR_STOP=1 -U ci_owner -d agentshield -c \
    "SELECT current_setting('server_version_num')::int = 160016
     AND (SELECT count(*) FROM flyway_schema_history WHERE success AND version IN ('1','2','3','4','5')) = 5
     AND NOT EXISTS (SELECT 1 FROM governance_requests)
     AND EXISTS (SELECT 1 FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid) WHERE a.usename='agentshield_app' AND s.ssl)
     AND NOT EXISTS (SELECT 1 FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid) WHERE a.usename='agentshield_app' AND NOT s.ssl);")
[[ "$result" == t ]] || { echo 'Flyway or PostgreSQL TLS session check failed.' >&2; exit 1; }
echo 'PostgreSQL 16.16, Flyway V1–V5, and certificate-verified JDBC connectivity passed.'

peak=$(cat "$cgroup_dir/memory.peak")
oom_events=$(awk '$1 == "oom" {print $2}' "$cgroup_dir/memory.events")
oom_kills=$(awk '$1 == "oom_kill" {print $2}' "$cgroup_dir/memory.events")
[[ "$peak" =~ ^[0-9]+$ && "$oom_events" == 0 && "$oom_kills" == 0 ]]
[[ $(docker inspect --format '{{.State.Running}}/{{.State.OOMKilled}}' "$app") == true/false ]]
printf 'Container peak: %d bytes. Gate: at most 450 MiB with zero OOM events.\n' "$peak"
[[ "$peak" -le $((450 * 1024 * 1024)) ]]
