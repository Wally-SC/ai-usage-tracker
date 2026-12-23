package handler

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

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

func New(svc *service.Service, log *slog.Logger) http.Handler {
	h := &Handler{svc: svc, log: log}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /events", h.createEvent)
	mux.HandleFunc("GET /developers/{id}/events", h.listEvents)
	mux.HandleFunc("GET /developers/{id}/summary", h.summary)
	mux.HandleFunc("GET /health", h.health)
	return h.logRequests(mux)
}

func (h *Handler) createEvent(w http.ResponseWriter, r *http.Request) {
	var in service.EventInput
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&in)

	// Com tipo errado num campo, o encoding/json preenche os outros campos e
	// devolve o primeiro erro de tipo. Seguimos para validar o resto e
	// responder todos os erros juntos.
	var typeErr *json.UnmarshalTypeError
	switch {
	case errors.As(err, &typeErr):
		field := typeErr.Field
		if field == "" {
			field = "body"
		}
		in.TypeErrors = []service.FieldError{{Field: field, Message: "tipo inválido"}}
	case err != nil:
		h.writeError(w, r, &service.ValidationError{Errors: []service.FieldError{
			{Field: "body", Message: "JSON inválido ou ausente"},
		}})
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
		h.log.WarnContext(ctx, "health check falhou", "error", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

type errorResponse struct {
	Errors []service.FieldError `json:"errors"`
}

// writeError mapeia erros de domínio para status HTTP. O que não é erro de
// domínio vira 500 sem detalhes no corpo. O detalhe completo vai só para o log.
func (h *Handler) writeError(w http.ResponseWriter, r *http.Request, err error) {
	var verr *service.ValidationError
	switch {
	case errors.As(err, &verr):
		writeJSON(w, http.StatusBadRequest, errorResponse{Errors: verr.Errors})
	case errors.Is(err, service.ErrDuplicate):
		writeJSON(w, http.StatusConflict, errorResponse{Errors: []service.FieldError{
			{Field: "event_id", Message: "já existe um evento com este event_id"},
		}})
	case errors.Is(err, service.ErrNotFound):
		writeJSON(w, http.StatusNotFound, errorResponse{Errors: []service.FieldError{
			{Field: "developer_id", Message: "nenhum evento encontrado para este developer"},
		}})
	default:
		h.log.ErrorContext(r.Context(), "erro interno", "method", r.Method, "path", r.URL.Path, "error", err)
		writeJSON(w, http.StatusInternalServerError, errorResponse{Errors: []service.FieldError{
			{Message: "erro interno"},
		}})
	}
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body) // cabeçalho já foi enviado; não há o que fazer se falhar
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (h *Handler) logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		h.log.InfoContext(r.Context(), "request",
			"method", r.Method,
			"path", r.URL.Path,
			"status", rec.status,
			"duration_ms", time.Since(start).Milliseconds(),
		)
	})
}
