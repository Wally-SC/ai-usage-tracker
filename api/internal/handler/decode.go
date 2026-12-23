package handler

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"aiusage/internal/service"
)

var (
	errInvalidJSON  = errors.New("JSON inválido ou ausente; esperado um objeto")
	errTrailingData = errors.New("conteúdo extra após o objeto JSON")
)

// decodeEventInput lê o body campo a campo. Decodificar direto na struct não
// serve: o encoding/json reporta só o primeiro erro de tipo e deixa os campos
// numéricos com tipo errado valendo 0 (que passa na regra cost_usd >= 0).
// Aqui cada campo com tipo errado vira o seu próprio erro, e a validação de
// regras acontece depois, no service.
//
// O erro devolvido é de formato do body (não é objeto, sobra conteúdo,
// excede o tamanho). Erros por campo vão em EventInput.TypeErrors.
func decodeEventInput(body io.Reader) (service.EventInput, error) {
	dec := json.NewDecoder(body)
	var raw map[string]json.RawMessage
	if err := dec.Decode(&raw); err != nil {
		return service.EventInput{}, bodyError(err, errInvalidJSON)
	}
	if raw == nil { // body "null"
		return service.EventInput{}, errInvalidJSON
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return service.EventInput{}, bodyError(err, errTrailingData)
	}

	var in service.EventInput
	decodeField(raw, "event_id", &in.EventID, &in.TypeErrors)
	decodeField(raw, "developer_id", &in.DeveloperID, &in.TypeErrors)
	decodeField(raw, "tool", &in.Tool, &in.TypeErrors)
	decodeField(raw, "quantity", &in.Quantity, &in.TypeErrors)
	decodeField(raw, "cost_usd", &in.CostUSD, &in.TypeErrors)
	decodeField(raw, "timestamp", &in.Timestamp, &in.TypeErrors)
	return in, nil
}

// decodeField só escreve em dst se o valor tem o tipo certo. JSON null deixa
// dst no valor zero: ponteiro nil para números, ou seja, "ausente".
func decodeField[T any](raw map[string]json.RawMessage, name string, dst *T, errs *[]service.FieldError) {
	value, ok := raw[name]
	if !ok {
		return
	}
	var decoded T
	if err := json.Unmarshal(value, &decoded); err != nil {
		*errs = append(*errs, service.FieldError{Field: name, Message: "tipo inválido"})
		return
	}
	*dst = decoded
}

// bodyError preserva o *http.MaxBytesError para o handler responder 413;
// qualquer outro erro de leitura vira a mensagem genérica.
func bodyError(err, fallback error) error {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return err
	}
	return fallback
}
