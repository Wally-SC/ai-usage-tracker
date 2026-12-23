package repository

import (
	"strings"
	"time"

	"aiusage/internal/service"
)

// sortKeyLayout tem largura fixa (sempre 9 casas de nanossegundo e "Z") para a
// ordem alfabética do sk ser igual à ordem cronológica. Com RFC3339Nano, que
// corta zeros, "…05Z" ficaria depois de "…05.5Z".
const sortKeyLayout = "2006-01-02T15:04:05.000000000Z"

func partitionKey(developerID string) string {
	return "DEV#" + developerID
}

// sortKey termina com o event_id para dois eventos no mesmo instante não
// colidirem na mesma chave.
func sortKey(e service.Event) string {
	return e.Timestamp.UTC().Format(sortKeyLayout) + "#" + e.EventID
}

func eventIDGuardKey(eventID string) string {
	return "EVENT#" + eventID
}

// validSortKey rejeita cursores forjados antes de mandá-los ao banco.
func validSortKey(sk string) bool {
	ts, id, ok := strings.Cut(sk, "#")
	if !ok || id == "" {
		return false
	}
	_, err := time.Parse(sortKeyLayout, ts)
	return err == nil
}
