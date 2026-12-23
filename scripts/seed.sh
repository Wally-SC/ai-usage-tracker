#!/bin/sh
# Popula a API com eventos de exemplo: 18 válidos (3 developers, 3 ferramentas,
# mês corrente e anterior) e 3 inválidos, que devem voltar 400.
#
# Uso: ./scripts/seed.sh            (API em http://localhost:8080)
#      API_URL=http://api:8080 ./scripts/seed.sh
#
# Os timestamps são relativos a "agora" (1 a 50 dias atrás), então o mês
# corrente sempre tem dados e nada cai no futuro. Os event_id são fixos:
# rodar de novo devolve 409 e não duplica nada.
set -eu

API_URL="${API_URL:-http://localhost:8080}"

echo "aguardando $API_URL/health ..."
i=0
until curl -fsS "$API_URL/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "API não respondeu em 60s" >&2
    exit 1
  fi
  sleep 1
done

# iso_ago DIAS HORAS -> timestamp UTC de DIAS dias e HORAS horas atrás.
# GNU/busybox usam "date -d @epoch"; BSD/macOS usa "date -r epoch".
iso_ago() {
  epoch=$(( $(date +%s) - $1 * 86400 - $2 * 3600 ))
  date -u -d "@$epoch" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -r "$epoch" +%Y-%m-%dT%H:%M:%SZ
}

ok=0
fail=0

# send ROTULO STATUS_ESPERADO JSON
send() {
  status=$(curl -s -o /tmp/seed_resp -w '%{http_code}' -X POST "$API_URL/events" \
    -H 'Content-Type: application/json' -d "$3")
  if [ "$status" = "$2" ] || { [ "$2" = 201 ] && [ "$status" = 409 ]; }; then
    ok=$((ok + 1))
    echo "  $status  $1"
  else
    fail=$((fail + 1))
    echo "  $status  $1  (esperado $2): $(cat /tmp/seed_resp)" >&2
  fi
}

# event N DEV TOOL QUANTITY COST DIAS HORAS
event() {
  send "$2 $3 há $6d" 201 "$(printf \
    '{"event_id":"a0000000-0000-4000-8000-%012d","developer_id":"%s","tool":"%s","quantity":%s,"cost_usd":%s,"timestamp":"%s"}' \
    "$1" "$2" "$3" "$4" "$5" "$(iso_ago "$6" "$7")")"
}

echo "eventos válidos:"
event  1 alice copilot  120  0.48    1 2
event  2 alice copilot  300  1.20    3 5
event  3 alice devin      2  4.50    5 1
event  4 alice bedrock 15000 0.90    8 3
event  5 alice devin      1  2.25   35 4
event  6 alice copilot  250  1.00   40 6
event  7 bruno bedrock 42000 2.52    1 1
event  8 bruno bedrock 18000 1.08    4 2
event  9 bruno copilot   80  0.32    6 7
event 10 bruno devin      3  6.75   33 2
event 11 bruno bedrock 25000 1.50   45 5
event 12 carla devin      4  9.00    2 3
event 13 carla devin      2  4.50    7 4
event 14 carla copilot  500  2.00    9 1
event 15 carla bedrock  9000 0.54   12 6
event 16 carla copilot  150  0.60   38 2
event 17 carla devin      1  2.25   42 3
event 18 carla bedrock 30000 1.80   50 1

echo "eventos inválidos (devem voltar 400):"
send "tool desconhecida" 400 \
  "{\"event_id\":\"b0000000-0000-4000-8000-000000000001\",\"developer_id\":\"alice\",\"tool\":\"chatgpt\",\"quantity\":1,\"cost_usd\":0.1,\"timestamp\":\"$(iso_ago 1 0)\"}"
send "quantity zero e custo negativo" 400 \
  "{\"event_id\":\"b0000000-0000-4000-8000-000000000002\",\"developer_id\":\"bruno\",\"tool\":\"copilot\",\"quantity\":0,\"cost_usd\":-1,\"timestamp\":\"$(iso_ago 1 0)\"}"
send "uuid inválido, sem developer, timestamp no futuro" 400 \
  '{"event_id":"nao-e-uuid","developer_id":"","tool":"devin","quantity":1,"cost_usd":1,"timestamp":"2999-01-01T00:00:00Z"}'

echo "ok: $ok  falhas: $fail"
[ "$fail" -eq 0 ]
