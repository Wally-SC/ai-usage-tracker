---
name: go-api-layers
description: Padrões de código Go desta API. Usar ao criar ou editar qualquer .go em api/.
---

- Mantenha o handler fino: decodificar request, chamar o service, escrever a resposta (status + JSON). Nenhuma regra de negócio no handler.
- Coloque validação e cálculo do resumo no service. O service não importa aws-sdk-go-v2.
- Declare no pacote service a interface do repositório de que ele precisa (consumidor define a interface); o service depende só dela.
- Isole todo acesso ao DynamoDB no repository: montar chaves, marshal/unmarshal, Query, PutItem, mapear erros do SDK para erros de domínio.
- Envolva erros sempre com contexto: `fmt.Errorf("salvar evento: %w", err)`. Compare com `errors.Is`/`errors.As`, nunca por string.
- Use erros sentinela de domínio (ex.: `ErrNotFound`, `ErrDuplicate`) para o handler traduzir em 404/409.
- Escreva testes table-driven com `t.Run`. Sem framework de mock: use um fake em memória que implementa a interface do service.
- Teste comportamento observável (status, corpo, erros acumulados, totais), não detalhes internos.
- Prefira nomes claros a comentários. Comente só o "porquê" não óbvio.
- Receba `context.Context` como primeiro parâmetro em toda chamada que faz I/O.
