package handler

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"aiusage/internal/domain"
	"aiusage/internal/service"
)

const (
	maxBodyBytes  = 1 << 20
	healthTimeout = 2 * time.Second
)

// Handler só traduz HTTP <-> service: decodifica, chama, escreve status e JSON.
type Handler struct {
	svc *service.Service
	log *slog.Logger
}

// New monta as rotas e os middlewares: request_id -> log -> CORS -> rotas.
// O request_id vem primeiro para o log e as respostas de erro já o terem.
func New(svc *service.Service, log *slog.Logger, corsAllowedOrigin string) http.Handler {
	h := &Handler{svc: svc, log: log}
	routes := []struct {
		method, path string
		handle       http.HandlerFunc
	}{
		{http.MethodPost, "/events", h.createEvent},
		{http.MethodGet, "/developers/{id}/events", h.listEvents},
		{http.MethodGet, "/developers/{id}/summary", h.summary},
		{http.MethodGet, "/overview", h.overview},
		{http.MethodGet, "/health", h.health},
	}

	mux := http.NewServeMux()
	for _, rt := range routes {
		mux.HandleFunc(rt.method+" "+rt.path, rt.handle)
		// O padrão com método é mais específico e ganha. Este, sem método,
		// só pega os outros métodos e responde 405 no formato JSON da API
		// (o 405 padrão do ServeMux é texto puro).
		mux.HandleFunc(rt.path, methodNotAllowed(rt.method))
	}
	mux.HandleFunc("/", notFound)

	return withRequestID(h.logRequests(cors(corsAllowedOrigin, mux)))
}

func (h *Handler) createEvent(w http.ResponseWriter, r *http.Request) {
	in, err := decodeEventInput(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		writeErrors(w, http.StatusRequestEntityTooLarge, domain.FieldError{
			Field: "body", Message: "corpo maior que o limite de 1 MiB",
		})
		return
	case err != nil:
		writeErrors(w, http.StatusBadRequest, domain.FieldError{Field: "body", Message: err.Error()})
		return
	}

	e, err := h.svc.CreateEvent(r.Context(), in)
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, e)
}

func (h *Handler) listEvents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, err := h.svc.ListEvents(r.Context(), r.PathValue("id"), q.Get("limit"), q.Get("next_token"))
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, page)
}

// squadPage acrescenta a paginação ao resumo da squad sem mexer no tipo de
// domínio: os campos do SquadSummary entram no mesmo nível do JSON.
type squadPage struct {
	domain.SquadSummary
	NextToken string `json:"next_token,omitempty"`
}

// overview é a visão do admin: o mês inteiro, de todo mundo.
func (h *Handler) overview(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	s, next, err := h.svc.SquadOverview(r.Context(), q.Get("month"), q.Get("limit"), q.Get("next_token"))
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, squadPage{SquadSummary: s, NextToken: next})
}

func (h *Handler) summary(w http.ResponseWriter, r *http.Request) {
	s, err := h.svc.MonthlySummary(r.Context(), r.PathValue("id"), r.URL.Query().Get("month"))
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, s)
}

func (h *Handler) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), healthTimeout)
	defer cancel()
	if err := h.svc.Health(ctx); err != nil {
		h.log.WarnContext(ctx, "health check falhou", "request_id", requestIDFrom(ctx), "error", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

type errorResponse struct {
	Errors []domain.FieldError `json:"errors"`
}

// writeError mapeia erros de domínio para status HTTP. O que não é erro de
// domínio vira 500 com mensagem genérica: o erro cru (inclusive do AWS SDK)
// vai só para o log, junto com o request_id para achar a requisição.
func (h *Handler) writeError(w http.ResponseWriter, r *http.Request, err error) {
	var verr *domain.ValidationError
	switch {
	case errors.As(err, &verr):
		writeErrors(w, http.StatusBadRequest, verr.Errors...)
	case errors.Is(err, domain.ErrDuplicate):
		writeErrors(w, http.StatusConflict, domain.FieldError{
			Field: "event_id", Message: "já existe um evento com este event_id",
		})
	case errors.Is(err, domain.ErrNotFound):
		writeErrors(w, http.StatusNotFound, domain.FieldError{
			Field: "developer_id", Message: "nenhum evento encontrado para este developer",
		})
	default:
		h.log.ErrorContext(r.Context(), "erro interno",
			"request_id", requestIDFrom(r.Context()),
			"method", r.Method,
			"path", r.URL.Path,
			"error", err,
		)
		writeErrors(w, http.StatusInternalServerError, domain.FieldError{
			Message: "erro interno; informe o request_id " + requestIDFrom(r.Context()),
		})
	}
}

func methodNotAllowed(allowed string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Allow", allowed)
		writeErrors(w, http.StatusMethodNotAllowed, domain.FieldError{
			Message: "método " + r.Method + " não permitido; use " + allowed,
		})
	}
}

func notFound(w http.ResponseWriter, _ *http.Request) {
	writeErrors(w, http.StatusNotFound, domain.FieldError{Message: "rota não encontrada"})
}

func writeErrors(w http.ResponseWriter, status int, errs ...domain.FieldError) {
	writeJSON(w, status, errorResponse{Errors: errs})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body) // cabeçalho já foi enviado; não há o que fazer se falhar
}
