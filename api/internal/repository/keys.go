package repository

import (
	"strings"
	"time"

	"aiusage/internal/domain"
)

// Desenho single-table: uma tabela com chave composta genérica PK/SK guarda
// dois tipos de item.
//
//	Evento:   PK = DEV#<developer_id>   SK = TS#<timestamp UTC>#<event_id>
//	Trava:    PK = EVT#<event_id>       SK = META
//	Registro: PK = DEVS                 SK = DEV#<developer_id>
//
// O registro existe porque as chaves acima não permitem a pergunta inversa —
// "quem são todos os developers?" — sem um Scan na tabela inteira. Com ele,
// uma Query numa partição só responde isso.
const (
	attrPK = "PK"
	attrSK = "SK"

	eventSortPrefix = "TS#"
	guardSortKey    = "META"

	registryPartition  = "DEVS"
	registrySortPrefix = "DEV#"
)

func registrySortKey(developerID string) string {
	return registrySortPrefix + developerID
}

// sortKeyLayout tem largura fixa (sempre 9 casas de nanossegundo e "Z") para a
// ordem alfabética do SK ser igual à ordem cronológica. Com RFC3339Nano, que
// corta zeros, "…05Z" ficaria depois de "…05.5Z".
const sortKeyLayout = "2006-01-02T15:04:05.000000000Z"

func partitionKey(developerID string) string {
	return "DEV#" + developerID
}

// sortKey termina com o event_id para dois eventos no mesmo instante não
// colidirem na mesma chave.
func sortKey(e domain.Event) string {
	return eventSortPrefix + e.Timestamp.UTC().Format(sortKeyLayout) + "#" + e.EventID
}

// monthPrefix é o começo do SK de qualquer evento do mês: "TS#2026-12-".
func monthPrefix(month string) string {
	return eventSortPrefix + month + "-"
}

func guardPartitionKey(eventID string) string {
	return "EVT#" + eventID
}

// validSortKey rejeita cursores forjados antes de mandá-los ao banco.
func validSortKey(sk string) bool {
	rest, ok := strings.CutPrefix(sk, eventSortPrefix)
	if !ok {
		return false
	}
	ts, id, ok := strings.Cut(rest, "#")
	if !ok || id == "" {
		return false
	}
	_, err := time.Parse(sortKeyLayout, ts)
	return err == nil
}
