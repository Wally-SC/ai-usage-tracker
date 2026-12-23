package repository

import (
	"context"
	"sort"
	"strings"
	"sync"

	"aiusage/internal/domain"
)

// Memory implementa service.EventRepository em memória, com a mesma semântica do
// Dynamo (ordem, cursor, duplicidade). Os testes de service e handler usam
// este repositório, então rodam sem LocalStack.
type Memory struct {
	mu     sync.Mutex
	events map[string]domain.Event // por event_id
}

func NewMemory() *Memory {
	return &Memory{events: make(map[string]domain.Event)}
}

func (m *Memory) Save(_ context.Context, e domain.Event) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, exists := m.events[e.EventID]; exists {
		return domain.ErrDuplicate
	}
	m.events[e.EventID] = e
	return nil
}

func (m *Memory) ListByDeveloper(_ context.Context, developerID string, limit int, cursor string) ([]domain.Event, string, error) {
	if cursor != "" && !validSortKey(cursor) {
		return nil, "", domain.ErrInvalidCursor
	}

	all := m.newestFirst(developerID)
	start := 0
	if cursor != "" {
		start = sort.Search(len(all), func(i int) bool { return sortKey(all[i]) < cursor })
	}

	end := min(start+limit, len(all))
	page := all[start:end]
	var next string
	if end < len(all) {
		next = sortKey(page[len(page)-1])
	}
	return page, next, nil
}

func (m *Memory) ListByDeveloperInMonth(_ context.Context, developerID, month string) ([]domain.Event, error) {
	var out []domain.Event
	for _, e := range m.newestFirst(developerID) {
		if strings.HasPrefix(sortKey(e), monthPrefix(month)) {
			out = append(out, e)
		}
	}
	return out, nil
}

func (m *Memory) Ping(context.Context) error { return nil }

func (m *Memory) newestFirst(developerID string) []domain.Event {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []domain.Event
	for _, e := range m.events {
		if e.DeveloperID == developerID {
			out = append(out, e)
		}
	}
	sort.Slice(out, func(i, j int) bool { return sortKey(out[i]) > sortKey(out[j]) })
	return out
}
