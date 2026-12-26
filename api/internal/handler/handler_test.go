package handler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"aiusage/internal/domain"
	"aiusage/internal/repository"
	"aiusage/internal/service"
)

var now = time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)

const allowedOrigin = "http://localhost:4200"

// newServer monta a pilha real (handler -> service -> repositório em memória).
// Os testes exercitam HTTP de ponta a ponta, sem DynamoDB.
func newServer(t *testing.T, repo service.EventRepository) *httptest.Server {
	t.Helper()
	svc := service.New(repo, func() time.Time { return now })
	srv := httptest.NewServer(New(svc, slog.New(slog.NewTextHandler(io.Discard, nil)), allowedOrigin))
	t.Cleanup(srv.Close)
	return srv
}

func eventJSON(id, dev, tool, ts string, cost float64) string {
	return fmt.Sprintf(`{"event_id":%q,"developer_id":%q,"tool":%q,"quantity":1,"cost_usd":%v,"timestamp":%q}`,
		id, dev, tool, cost, ts)
}

func uuidN(n int) string { return fmt.Sprintf("00000000-0000-4000-8000-%012d", n) }

func post(t *testing.T, srv *httptest.Server, body string) *http.Response {
	t.Helper()
	resp, err := http.Post(srv.URL+"/events", "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func get(t *testing.T, srv *httptest.Server, path string) *http.Response {
	t.Helper()
	resp, err := http.Get(srv.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func decode[T any](t *testing.T, resp *http.Response) T {
	t.Helper()
	var v T
	if err := json.NewDecoder(resp.Body).Decode(&v); err != nil {
		t.Fatalf("decodificar resposta: %v", err)
	}
	return v
}

func errorFields(t *testing.T, resp *http.Response) []string {
	t.Helper()
	body := decode[errorResponse](t, resp)
	out := make([]string, len(body.Errors))
	for i, e := range body.Errors {
		out[i] = e.Field
	}
	return out
}

func TestCreateEvent(t *testing.T) {
	tests := []struct {
		name       string
		body       string
		wantStatus int
		wantFields []string
	}{
		{
			name:       "válido",
			body:       eventJSON(uuidN(1), "alice", "devin", "2026-12-01T10:00:00Z", 2.5),
			wantStatus: http.StatusCreated,
		},
		{
			name:       "todos os campos inválidos devolvem todos os erros",
			body:       `{"event_id":"x","developer_id":"","tool":"gpt","quantity":0,"cost_usd":-1,"timestamp":"2099-01-01T00:00:00Z"}`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"event_id", "developer_id", "tool", "quantity", "cost_usd", "timestamp"},
		},
		{
			name:       "tipo errado num campo não esconde erros dos outros",
			body:       `{"event_id":"x","developer_id":"alice","tool":"devin","quantity":"dez","cost_usd":1,"timestamp":"2026-12-01T10:00:00Z"}`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"quantity", "event_id"},
		},
		{
			// Antes, o segundo campo com tipo errado sumia: o encoding/json o
			// deixava valendo 0, que passa em cost_usd >= 0.
			name:       "dois campos com tipo errado geram dois erros",
			body:       `{"event_id":"` + uuidN(1) + `","developer_id":"a","tool":"devin","quantity":"dez","cost_usd":"abc","timestamp":"2026-12-01T10:00:00Z"}`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"quantity", "cost_usd"},
		},
		{
			name:       "null em campo numérico conta como ausente",
			body:       `{"event_id":"` + uuidN(1) + `","developer_id":"a","tool":"devin","quantity":1,"cost_usd":null,"timestamp":"2026-12-01T10:00:00Z"}`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"cost_usd"},
		},
		{
			name:       "JSON malformado",
			body:       `{"event_id":`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"body"},
		},
		{
			name:       "conteúdo depois do objeto JSON",
			body:       eventJSON(uuidN(1), "alice", "devin", "2026-12-01T10:00:00Z", 1) + ` lixo`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"body"},
		},
		{
			name:       "body que não é objeto",
			body:       `[1,2]`,
			wantStatus: http.StatusBadRequest,
			wantFields: []string{"body"},
		},
		{
			name:       "body acima de 1 MiB",
			body:       `{"developer_id":"` + strings.Repeat("a", maxBodyBytes) + `"}`,
			wantStatus: http.StatusRequestEntityTooLarge,
			wantFields: []string{"body"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			srv := newServer(t, repository.NewMemory())

			resp := post(t, srv, tt.body)

			if resp.StatusCode != tt.wantStatus {
				t.Fatalf("status = %d, quer %d", resp.StatusCode, tt.wantStatus)
			}
			if tt.wantStatus != http.StatusCreated {
				if got := errorFields(t, resp); strings.Join(got, ",") != strings.Join(tt.wantFields, ",") {
					t.Errorf("campos com erro = %v, quer %v", got, tt.wantFields)
				}
			}
		})
	}
}

func TestCreateEventDuplicado(t *testing.T) {
	srv := newServer(t, repository.NewMemory())
	post(t, srv, eventJSON(uuidN(1), "alice", "devin", "2026-12-01T10:00:00Z", 1))

	// Mesmo event_id com outro developer e outro timestamp ainda é duplicado.
	resp := post(t, srv, eventJSON(uuidN(1), "bob", "copilot", "2026-12-02T10:00:00Z", 1))

	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("status = %d, quer 409", resp.StatusCode)
	}
}

func seed(t *testing.T, srv *httptest.Server, n int) {
	t.Helper()
	for i := 1; i <= n; i++ {
		ts := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Add(time.Duration(i) * time.Hour).Format(time.RFC3339)
		if resp := post(t, srv, eventJSON(uuidN(i), "alice", "copilot", ts, 1)); resp.StatusCode != http.StatusCreated {
			t.Fatalf("seed %d: status %d", i, resp.StatusCode)
		}
	}
}

func TestListEvents(t *testing.T) {
	srv := newServer(t, repository.NewMemory())
	seed(t, srv, 25)

	t.Run("limite padrão 20, mais recente primeiro", func(t *testing.T) {
		page := decode[service.EventPage](t, get(t, srv, "/developers/alice/events"))

		if len(page.Items) != service.DefaultLimit {
			t.Fatalf("veio %d eventos, quer %d", len(page.Items), service.DefaultLimit)
		}
		for i := 1; i < len(page.Items); i++ {
			if page.Items[i].Timestamp.After(page.Items[i-1].Timestamp) {
				t.Fatalf("evento %d é mais novo que o anterior: lista fora de ordem", i)
			}
		}
		if page.Items[0].EventID != uuidN(25) {
			t.Errorf("primeiro = %s, quer o mais recente %s", page.Items[0].EventID, uuidN(25))
		}
	})

	t.Run("next_token percorre tudo sem repetir", func(t *testing.T) {
		seen := map[string]bool{}
		path := "/developers/alice/events?limit=10"
		for path != "" {
			page := decode[service.EventPage](t, get(t, srv, path))
			for _, e := range page.Items {
				if seen[e.EventID] {
					t.Fatalf("evento %s repetido entre páginas", e.EventID)
				}
				seen[e.EventID] = true
			}
			path = ""
			if page.NextToken != "" {
				path = "/developers/alice/events?limit=10&next_token=" + page.NextToken
			}
		}
		if len(seen) != 25 {
			t.Errorf("paginação trouxe %d eventos, quer 25", len(seen))
		}
	})

	statusTests := []struct {
		name       string
		path       string
		wantStatus int
		wantFields []string
	}{
		{"limit acima do máximo", "/developers/alice/events?limit=101", http.StatusBadRequest, []string{"limit"}},
		{"limit não numérico", "/developers/alice/events?limit=abc", http.StatusBadRequest, []string{"limit"}},
		{"limit e token inválidos juntos", "/developers/alice/events?limit=0&next_token=***", http.StatusBadRequest, []string{"limit", "next_token"}},
		{"token forjado", "/developers/alice/events?next_token=bGl4bw", http.StatusBadRequest, []string{"next_token"}},
		{"developer sem dados", "/developers/ninguem/events", http.StatusNotFound, []string{"developer_id"}},
	}
	for _, tt := range statusTests {
		t.Run(tt.name, func(t *testing.T) {
			resp := get(t, srv, tt.path)
			if resp.StatusCode != tt.wantStatus {
				t.Fatalf("status = %d, quer %d", resp.StatusCode, tt.wantStatus)
			}
			if got := errorFields(t, resp); strings.Join(got, ",") != strings.Join(tt.wantFields, ",") {
				t.Errorf("campos com erro = %v, quer %v", got, tt.wantFields)
			}
		})
	}
}

func TestSummary(t *testing.T) {
	srv := newServer(t, repository.NewMemory())
	for i, ev := range []struct{ tool, ts string }{
		{"devin", "2026-12-01T10:00:00Z"},
		{"copilot", "2026-12-14T23:59:59Z"},
		{"copilot", "2026-11-30T23:59:59Z"}, // mês anterior: fora do resumo de dezembro
	} {
		post(t, srv, eventJSON(uuidN(i+1), "alice", ev.tool, ev.ts, 0.1))
	}

	t.Run("sem month usa o mês corrente", func(t *testing.T) {
		resp := get(t, srv, "/developers/alice/summary")
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d", resp.StatusCode)
		}
		s := decode[domain.Summary](t, resp)
		if s.Month != "2026-12" || s.TotalEvents != 2 || s.TotalCostUSD != domain.MicroUSDFromFloat(0.2) {
			t.Errorf("resumo = %+v, quer 2026-12 com 2 eventos e 0.2 usd", s)
		}
	})

	t.Run("mês sem eventos de developer conhecido é zerado", func(t *testing.T) {
		resp := get(t, srv, "/developers/alice/summary?month=2026-10")
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, quer 200", resp.StatusCode)
		}
		if s := decode[domain.Summary](t, resp); s.TotalEvents != 0 {
			t.Errorf("total_events = %d, quer 0", s.TotalEvents)
		}
	})

	statusTests := []struct {
		name       string
		path       string
		wantStatus int
	}{
		{"month inválido", "/developers/alice/summary?month=abc", http.StatusBadRequest},
		{"month com mês 13", "/developers/alice/summary?month=2026-13", http.StatusBadRequest},
		{"developer sem dados", "/developers/ninguem/summary?month=2026-12", http.StatusNotFound},
	}
	for _, tt := range statusTests {
		t.Run(tt.name, func(t *testing.T) {
			if resp := get(t, srv, tt.path); resp.StatusCode != tt.wantStatus {
				t.Errorf("status = %d, quer %d", resp.StatusCode, tt.wantStatus)
			}
		})
	}
}

func TestDeveloperIDComEspacosNaURL(t *testing.T) {
	srv := newServer(t, repository.NewMemory())
	post(t, srv, eventJSON(uuidN(1), " alice ", "devin", "2026-12-01T10:00:00Z", 1))

	for _, path := range []string{"/developers/%20alice%20/events", "/developers/%20alice/summary?month=2026-12"} {
		if resp := get(t, srv, path); resp.StatusCode != http.StatusOK {
			t.Errorf("GET %s = %d; quer 200 (gravado como \"alice\")", path, resp.StatusCode)
		}
	}

	resp := get(t, srv, "/developers/%20/summary?month=abc")
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("developer só com espaços: status %d, quer 400", resp.StatusCode)
	}
	if got := errorFields(t, resp); strings.Join(got, ",") != "developer_id,month" {
		t.Errorf("campos com erro = %v, quer developer_id e month juntos", got)
	}
}

func TestRotasForaDoContratoRespondemJSON(t *testing.T) {
	srv := newServer(t, repository.NewMemory())

	tests := []struct {
		method, path string
		wantStatus   int
		wantAllow    string
	}{
		{http.MethodGet, "/events", http.StatusMethodNotAllowed, "POST"},
		{http.MethodDelete, "/developers/alice/events", http.StatusMethodNotAllowed, "GET"},
		{http.MethodGet, "/nao-existe", http.StatusNotFound, ""},
	}
	for _, tt := range tests {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			req, _ := http.NewRequest(tt.method, srv.URL+tt.path, nil)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()

			if resp.StatusCode != tt.wantStatus {
				t.Fatalf("status = %d, quer %d", resp.StatusCode, tt.wantStatus)
			}
			if got := resp.Header.Get("Allow"); got != tt.wantAllow {
				t.Errorf("Allow = %q, quer %q", got, tt.wantAllow)
			}
			if body := decode[errorResponse](t, resp); len(body.Errors) != 1 {
				t.Errorf("corpo deveria ter 1 erro no formato da API, veio %+v", body)
			}
		})
	}
}

type brokenRepo struct{ *repository.Memory }

func (brokenRepo) Ping(context.Context) error { return errors.New("conexão recusada") }

func TestHealth(t *testing.T) {
	tests := []struct {
		name       string
		repo       service.EventRepository
		wantStatus int
	}{
		{"banco acessível", repository.NewMemory(), http.StatusOK},
		{"banco inacessível", brokenRepo{repository.NewMemory()}, http.StatusServiceUnavailable},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if resp := get(t, newServer(t, tt.repo), "/health"); resp.StatusCode != tt.wantStatus {
				t.Errorf("status = %d, quer %d", resp.StatusCode, tt.wantStatus)
			}
		})
	}
}

func TestCORS(t *testing.T) {
	srv := newServer(t, repository.NewMemory())

	tests := []struct {
		name        string
		method      string
		origin      string
		preflight   bool
		wantStatus  int
		wantAllowed bool
	}{
		{"origem permitida recebe o header", http.MethodGet, allowedOrigin, false, http.StatusOK, true},
		{"preflight da origem permitida responde 204", http.MethodOptions, allowedOrigin, true, http.StatusNoContent, true},
		{"outra origem não é liberada", http.MethodGet, "https://site-malicioso.example", false, http.StatusOK, false},
		{"preflight de outra origem não é atendido", http.MethodOptions, "https://site-malicioso.example", true, http.StatusMethodNotAllowed, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req, _ := http.NewRequest(tt.method, srv.URL+"/health", nil)
			req.Header.Set("Origin", tt.origin)
			if tt.preflight {
				req.Header.Set("Access-Control-Request-Method", http.MethodGet)
			}
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()

			if resp.StatusCode != tt.wantStatus {
				t.Errorf("status = %d, quer %d", resp.StatusCode, tt.wantStatus)
			}
			got := resp.Header.Get("Access-Control-Allow-Origin")
			if tt.wantAllowed && got != allowedOrigin {
				t.Errorf("Access-Control-Allow-Origin = %q, quer %q", got, allowedOrigin)
			}
			if !tt.wantAllowed && got != "" {
				t.Errorf("Access-Control-Allow-Origin = %q, não deveria existir (nunca *)", got)
			}
		})
	}
}

func TestRequestID(t *testing.T) {
	srv := newServer(t, repository.NewMemory())

	t.Run("gera um id quando o cliente não manda", func(t *testing.T) {
		if id := get(t, srv, "/health").Header.Get("X-Request-ID"); len(id) != 32 {
			t.Errorf("X-Request-ID = %q, quer 32 caracteres hex", id)
		}
	})

	t.Run("reaproveita o id válido do cliente", func(t *testing.T) {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/health", nil)
		req.Header.Set("X-Request-ID", "abc-123")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if id := resp.Header.Get("X-Request-ID"); id != "abc-123" {
			t.Errorf("X-Request-ID = %q, quer abc-123", id)
		}
	})

	t.Run("troca um id inválido do cliente", func(t *testing.T) {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/health", nil)
		req.Header.Set("X-Request-ID", "linha\tcom\tlixo para o log")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if id := resp.Header.Get("X-Request-ID"); len(id) != 32 {
			t.Errorf("X-Request-ID = %q, quer um id novo de 32 caracteres", id)
		}
	})
}

type failingRepo struct{ *repository.Memory }

func (failingRepo) ListByDeveloper(context.Context, string, int, string) ([]domain.Event, string, error) {
	return nil, "", errors.New("dynamodb: AccessDeniedException: segredo interno")
}

// Um 500 não pode vazar o erro cru (ex.: do AWS SDK); só uma mensagem
// genérica com o request_id para cruzar com o log.
func TestErroInternoNaoVazaDetalhes(t *testing.T) {
	resp := get(t, newServer(t, failingRepo{repository.NewMemory()}), "/developers/alice/events")

	if resp.StatusCode != http.StatusInternalServerError {
		t.Fatalf("status = %d, quer 500", resp.StatusCode)
	}
	id := resp.Header.Get("X-Request-ID")
	body := decode[errorResponse](t, resp)
	if len(body.Errors) != 1 || strings.Contains(body.Errors[0].Message, "AccessDenied") ||
		!strings.Contains(body.Errors[0].Message, id) {
		t.Errorf("corpo do 500 = %+v; quer mensagem genérica com o request_id %s", body, id)
	}
}

func TestOverview(t *testing.T) {
	srv := newServer(t, repository.NewMemory())
	for i, ev := range []struct {
		dev, tool, ts string
		cost          float64
	}{
		{"alice", "devin", "2026-12-01T10:00:00Z", 0.10},
		{"bob", "copilot", "2026-12-02T10:00:00Z", 0.50},
		{"bob", "copilot", "2026-12-03T10:00:00Z", 0.25},
		{"carol", "bedrock", "2026-11-30T23:59:59Z", 9.00}, // outro mês
	} {
		post(t, srv, eventJSON(uuidN(i+1), ev.dev, ev.tool, ev.ts, ev.cost))
	}

	t.Run("ordena por custo decrescente e soma a squad", func(t *testing.T) {
		resp := get(t, srv, "/overview?month=2026-12")
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, quer 200", resp.StatusCode)
		}
		page := decode[squadPage](t, resp)

		if page.Month != "2026-12" || page.TotalEvents != 3 {
			t.Errorf("mês = %q, eventos = %d; quer 2026-12 com 3", page.Month, page.TotalEvents)
		}
		if page.TotalCostUSD != domain.MicroUSDFromFloat(0.85) {
			t.Errorf("custo = %v, quer 0.85 usd", page.TotalCostUSD)
		}
		// carol entra zerada: está registrada, mas não consumiu em dezembro.
		var order []string
		for _, d := range page.Developers {
			order = append(order, d.DeveloperID)
		}
		if fmt.Sprint(order) != "[bob alice carol]" {
			t.Errorf("ordem = %v, quer [bob alice carol]", order)
		}
	})

	t.Run("sem month usa o mês corrente", func(t *testing.T) {
		if page := decode[squadPage](t, get(t, srv, "/overview")); page.Month != "2026-12" {
			t.Errorf("mês = %q, quer 2026-12", page.Month)
		}
	})

	t.Run("pagina e devolve next_token opaco", func(t *testing.T) {
		page := decode[squadPage](t, get(t, srv, "/overview?month=2026-12&limit=2"))
		if len(page.Developers) != 2 || page.NextToken == "" {
			t.Fatalf("developers = %d, next = %q; quer 2 com next", len(page.Developers), page.NextToken)
		}
		next := decode[squadPage](t, get(t, srv, "/overview?month=2026-12&limit=2&next_token="+page.NextToken))
		if len(next.Developers) != 1 || next.NextToken != "" {
			t.Errorf("página 2 = %d developers, next = %q; quer 1 sem next", len(next.Developers), next.NextToken)
		}
	})

	for _, tt := range []struct {
		name, path string
		want       int
	}{
		{"month inválido", "/overview?month=abc", http.StatusBadRequest},
		{"limit fora da faixa", "/overview?limit=0", http.StatusBadRequest},
		{"next_token forjado", "/overview?next_token=nao-e-base64!", http.StatusBadRequest},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if resp := get(t, srv, tt.path); resp.StatusCode != tt.want {
				t.Errorf("status = %d, quer %d", resp.StatusCode, tt.want)
			}
		})
	}
}
