package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"aiusage/internal/domain"
)

// eventItem é o formato do evento gravado na tabela. O custo vai como inteiro
// de micro-USD, sem passar por float no banco.
type eventItem struct {
	PK           string  `dynamodbav:"PK"`
	SK           string  `dynamodbav:"SK"`
	EventID      string  `dynamodbav:"event_id"`
	DeveloperID  string  `dynamodbav:"developer_id"`
	Tool         string  `dynamodbav:"tool"`
	Quantity     float64 `dynamodbav:"quantity"`
	CostMicroUSD int64   `dynamodbav:"cost_micro_usd"`
	Timestamp    string  `dynamodbav:"timestamp"`
}

func newEventItem(e domain.Event) eventItem {
	return eventItem{
		PK:           partitionKey(e.DeveloperID),
		SK:           sortKey(e),
		EventID:      e.EventID,
		DeveloperID:  e.DeveloperID,
		Tool:         string(e.Tool),
		Quantity:     e.Quantity,
		CostMicroUSD: int64(e.CostUSD),
		Timestamp:    e.Timestamp.UTC().Format(time.RFC3339Nano),
	}
}

func (it eventItem) toEvent() (domain.Event, error) {
	ts, err := time.Parse(time.RFC3339Nano, it.Timestamp)
	if err != nil {
		return domain.Event{}, fmt.Errorf("timestamp do item %s: %w", it.SK, err)
	}
	return domain.Event{
		EventID:     it.EventID,
		DeveloperID: it.DeveloperID,
		Tool:        domain.Tool(it.Tool),
		Quantity:    it.Quantity,
		CostUSD:     domain.MicroUSD(it.CostMicroUSD),
		Timestamp:   ts,
	}, nil
}

type Dynamo struct {
	client *dynamodb.Client
	table  string
}

func NewDynamo(client *dynamodb.Client, table string) *Dynamo {
	return &Dynamo{client: client, table: table}
}

// Save grava, numa transação, o evento e um item-trava (PK = EVT#<id>, SK = META).
// A chave do evento contém developer e timestamp, então só ela não impediria
// o mesmo event_id com outro timestamp. A trava garante o event_id único na
// tabela inteira. Se qualquer condição falhar, nada é gravado.
func (d *Dynamo) Save(ctx context.Context, e domain.Event) error {
	item, err := attributevalue.MarshalMap(newEventItem(e))
	if err != nil {
		return fmt.Errorf("serializar evento: %w", err)
	}
	guard := map[string]types.AttributeValue{
		attrPK: &types.AttributeValueMemberS{Value: guardPartitionKey(e.EventID)},
		attrSK: &types.AttributeValueMemberS{Value: guardSortKey},
	}
	notExists := aws.String("attribute_not_exists(PK)")

	_, err = d.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{
		TransactItems: []types.TransactWriteItem{
			{Put: &types.Put{TableName: &d.table, Item: guard, ConditionExpression: notExists}},
			{Put: &types.Put{TableName: &d.table, Item: item, ConditionExpression: notExists}},
		},
	})

	var canceled *types.TransactionCanceledException
	if errors.As(err, &canceled) && conditionFailed(canceled) {
		return domain.ErrDuplicate
	}
	if err != nil {
		return fmt.Errorf("dynamodb TransactWriteItems: %w", err)
	}
	return nil
}

func conditionFailed(e *types.TransactionCanceledException) bool {
	for _, r := range e.CancellationReasons {
		if aws.ToString(r.Code) == "ConditionalCheckFailed" {
			return true
		}
	}
	return false
}

func (d *Dynamo) ListByDeveloper(ctx context.Context, developerID string, limit int, cursor string) ([]domain.Event, string, error) {
	pk := &types.AttributeValueMemberS{Value: partitionKey(developerID)}
	in := &dynamodb.QueryInput{
		TableName: &d.table,
		// begins_with(SK, "TS#") lê só itens de evento da partição: se um dia a
		// partição DEV# ganhar outro tipo de item, ele não entra na listagem.
		KeyConditionExpression: aws.String("PK = :pk AND begins_with(SK, :ts)"),
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":pk": pk,
			":ts": &types.AttributeValueMemberS{Value: eventSortPrefix},
		},
		ScanIndexForward: aws.Bool(false), // SK decrescente = mais recente primeiro
		// Um item a mais: com Limit=N exato, o Dynamo devolve LastEvaluatedKey
		// mesmo quando não sobra nada, e o cliente ganharia um next_token que
		// leva a uma página vazia. O item extra diz se há mesmo outra página.
		Limit: aws.Int32(int32(limit + 1)),
	}
	if cursor != "" {
		if !validSortKey(cursor) {
			return nil, "", domain.ErrInvalidCursor
		}
		in.ExclusiveStartKey = map[string]types.AttributeValue{
			attrPK: pk,
			attrSK: &types.AttributeValueMemberS{Value: cursor},
		}
	}

	out, err := d.client.Query(ctx, in)
	if err != nil {
		return nil, "", fmt.Errorf("dynamodb Query: %w", err)
	}
	events, err := toEvents(out.Items)
	if err != nil {
		return nil, "", err
	}

	if len(events) > limit {
		events = events[:limit]
		return events, sortKey(events[limit-1]), nil
	}
	// Menos itens que o pedido, mas com LastEvaluatedKey: a Query parou no
	// teto de 1 MB por chamada, então pode haver mais.
	if sk, ok := out.LastEvaluatedKey[attrSK].(*types.AttributeValueMemberS); ok {
		return events, sk.Value, nil
	}
	return events, "", nil
}

// ListByDeveloperInMonth funciona porque o SK começa com o timestamp em UTC:
// begins_with(SK, "TS#2026-12-") pega exatamente o mês. A Query devolve no máximo
// 1 MB por chamada, então o paginator segue até a última página.
func (d *Dynamo) ListByDeveloperInMonth(ctx context.Context, developerID, month string) ([]domain.Event, error) {
	paginator := dynamodb.NewQueryPaginator(d.client, &dynamodb.QueryInput{
		TableName:              &d.table,
		KeyConditionExpression: aws.String("PK = :pk AND begins_with(SK, :month)"),
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":pk":    &types.AttributeValueMemberS{Value: partitionKey(developerID)},
			":month": &types.AttributeValueMemberS{Value: monthPrefix(month)},
		},
	})

	var events []domain.Event
	for paginator.HasMorePages() {
		out, err := paginator.NextPage(ctx)
		if err != nil {
			return nil, fmt.Errorf("dynamodb Query: %w", err)
		}
		page, err := toEvents(out.Items)
		if err != nil {
			return nil, err
		}
		events = append(events, page...)
	}
	return events, nil
}

// Ping confere se a tabela existe e responde: é o que o /health precisa saber.
func (d *Dynamo) Ping(ctx context.Context) error {
	if _, err := d.client.DescribeTable(ctx, &dynamodb.DescribeTableInput{TableName: &d.table}); err != nil {
		return fmt.Errorf("dynamodb DescribeTable %s: %w", d.table, err)
	}
	return nil
}

func toEvents(items []map[string]types.AttributeValue) ([]domain.Event, error) {
	var raw []eventItem
	if err := attributevalue.UnmarshalListOfMaps(items, &raw); err != nil {
		return nil, fmt.Errorf("desserializar eventos: %w", err)
	}
	events := make([]domain.Event, 0, len(raw))
	for _, it := range raw {
		e, err := it.toEvent()
		if err != nil {
			return nil, err
		}
		events = append(events, e)
	}
	return events, nil
}
