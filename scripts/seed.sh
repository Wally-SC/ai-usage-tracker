#!/bin/sh
# Popula a API com eventos de exemplo: 36 válidos (7 developers, 3 ferramentas,
# espalhados por 12 meses), 3 inválidos (400) e 1 duplicado explícito (409).
#
# Uso: ./scripts/seed.sh            (API em http://localhost:8080)
#      API_URL=http://api:8080 ./scripts/seed.sh
#
# Os developers são propositalmente diferentes entre si, para a tela ser
# exercitada em mais de um formato:
#   dev-123  um evento por mês ao longo do ano inteiro (histórico completo)
#   dev-456  só os últimos meses (usuário recente, concentrado)
#   dev-789  só o mês corrente, para o mês anterior mostrar o estado vazio
#            (200 zerado, last_activity null)
#   dev-901  nenhum evento no mês corrente, o espelho do caso acima
#   dev-234, dev-567, dev-890  volumes e misturas diferentes, para a listagem
#            não ficar com três linhas parecidas
#
# Os timestamps são relativos a "agora" (de horas a 50 dias atrás), então
# nada cai no futuro. Os eventos de iso_this_month ficam presos ao mês
# corrente mesmo se o script rodar no dia 1. Os event_id são fixos: rodar de
# novo devolve 409 e não duplica nada.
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

# iso_secs_ago SEGUNDOS -> timestamp UTC de SEGUNDOS atrás.
# GNU/busybox usam "date -d @epoch"; BSD/macOS usa "date -r epoch".
iso_secs_ago() {
  epoch=$(( $(date +%s) - $1 ))
  date -u -d "@$epoch" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -r "$epoch" +%Y-%m-%dT%H:%M:%SZ
}

# iso_ago DIAS HORAS -> timestamp UTC de DIAS dias e HORAS horas atrás.
iso_ago() {
  iso_secs_ago $(( $1 * 86400 + $2 * 3600 ))
}

# Segundos desde 00:00 UTC do dia 1 do mês corrente. ${x#0} tira o zero à
# esquerda, porque "08" seria lido como octal inválido na aritmética do shell.
seconds_into_month() {
  set -- $(date -u "+%d %H %M %S")
  echo $(( (${1#0} - 1) * 86400 + ${2#0} * 3600 + ${3#0} * 60 + ${4#0} ))
}

# iso_this_month HORAS -> HORAS atrás, mas nunca antes do início do mês
# corrente. Garante dados no mês corrente mesmo rodando no dia 1.
iso_this_month() {
  ago=$(( $1 * 3600 ))
  max=$(seconds_into_month)
  [ "$ago" -gt "$max" ] && ago=$max
  iso_secs_ago "$ago"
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
    '{"event_id":"a000%04d-0000-4000-8000-000000000000","developer_id":"%s","tool":"%s","quantity":%s,"cost_usd":%s,"timestamp":"%s"}' \
    "$1" "$2" "$3" "$4" "$5" "$(iso_ago "$6" "$7")")"
}

# event_this_month N DEV TOOL QUANTITY COST HORAS
event_this_month() {
  send "$2 $3 no mês corrente" 201 "$(printf \
    '{"event_id":"a000%04d-0000-4000-8000-000000000000","developer_id":"%s","tool":"%s","quantity":%s,"cost_usd":%s,"timestamp":"%s"}' \
    "$1" "$2" "$3" "$4" "$5" "$(iso_this_month "$6")")"
}

echo "eventos válidos:"
# dev-123: um evento por mês ao longo do ano, do mais antigo ao mais recente.
event  1 dev-123 copilot    120  0.48  335 2
event  2 dev-123 devin        2  4.50  305 5
event  3 dev-123 bedrock  15000  0.90  275 3
event  4 dev-123 copilot    300  1.20  245 1
event  5 dev-123 devin        1  2.25  215 4
event  6 dev-123 bedrock  22000  1.32  185 6
event  7 dev-123 copilot    250  1.00  155 2
event  8 dev-123 devin        3  6.75  125 7
event  9 dev-123 bedrock   9000  0.54   95 3
event 10 dev-123 copilot    180  0.72   65 5
event 11 dev-123 devin        2  4.50   35 1
event 12 dev-123 bedrock  15000  0.90    8 3
event_this_month 13 dev-123 copilot  120 0.48 2

# dev-456: concentrado nos últimos meses.
event 14 dev-456 bedrock  42000  2.52    1 1
event 15 dev-456 bedrock  18000  1.08    4 2
event 16 dev-456 copilot     80  0.32    6 7
event 17 dev-456 devin        3  6.75   33 2
event 18 dev-456 bedrock  25000  1.50   45 5
event_this_month 19 dev-456 copilot   60 0.24 3

# dev-789: só o mês corrente (ver iso_this_month).
event_this_month 20 dev-789 devin      4 9.00  51
event_this_month 21 dev-789 devin      2 4.50 172
event_this_month 22 dev-789 copilot  500 2.00 217
event_this_month 23 dev-789 bedrock 9000 0.54 294
event_this_month 24 dev-789 devin      1 2.25   4

# dev-234, dev-567, dev-890: perfis diferentes entre si.
event 25 dev-234 devin        5 11.25  160 2
event 26 dev-234 copilot    400  1.60  130 4
event 27 dev-234 bedrock  50000  3.00  100 6
event_this_month 28 dev-234 devin      1 2.25 6

event 29 dev-567 copilot    900  3.60   70 3
event 30 dev-567 bedrock  12000  0.72   40 5
event_this_month 31 dev-567 copilot  220 0.88 9

event 32 dev-890 devin        8 18.00  200 1
event 33 dev-890 bedrock  60000  3.60   20 2
event_this_month 34 dev-890 bedrock 7000 0.42 12

# dev-901: nenhum evento no mês corrente, para o resumo vir 200 zerado.
event 35 dev-901 copilot    140  0.56  250 3
event 36 dev-901 devin        1  2.25  180 5

echo "eventos inválidos (devem voltar 400):"
send "tool desconhecida" 400 \
  "{\"event_id\":\"b0000000-0000-4000-8000-000000000001\",\"developer_id\":\"dev-123\",\"tool\":\"chatgpt\",\"quantity\":1,\"cost_usd\":0.1,\"timestamp\":\"$(iso_ago 1 0)\"}"
send "quantity zero e custo negativo" 400 \
  "{\"event_id\":\"b0000000-0000-4000-8000-000000000002\",\"developer_id\":\"dev-456\",\"tool\":\"copilot\",\"quantity\":0,\"cost_usd\":-1,\"timestamp\":\"$(iso_ago 1 0)\"}"
send "uuid inválido, sem developer, timestamp no futuro" 400 \
  '{"event_id":"nao-e-uuid","developer_id":"","tool":"devin","quantity":1,"cost_usd":1,"timestamp":"2999-01-01T00:00:00Z"}'

echo "evento duplicado (deve voltar 409):"
send "mesmo event_id com outro developer e timestamp" 409 \
  "{\"event_id\":\"a0000001-0000-4000-8000-000000000000\",\"developer_id\":\"dev-456\",\"tool\":\"devin\",\"quantity\":1,\"cost_usd\":1,\"timestamp\":\"$(iso_ago 1 0)\"}"

echo "ok: $ok  falhas: $fail"
[ "$fail" -eq 0 ]
