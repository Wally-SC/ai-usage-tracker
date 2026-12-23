---
name: angular-estados
description: Padrões do frontend Angular. Usar ao criar ou editar arquivos em frontend/.
---

- Use standalone components; não crie NgModules.
- Use signals para estado (`signal`, `computed`); use `ChangeDetectionStrategy.OnPush` em todo componente.
- Centralize HTTP num service tipado; declare interfaces que espelham exatamente os contratos JSON da API (snake_case incluso).
- Trate sempre os quatro estados: loading, erro, vazio, sucesso. Modele como um tipo explícito, não com vários booleanos soltos.
- Nunca use `any`. Use `unknown` e estreite o tipo quando necessário.
- Tire lógica de apresentação do template: formatação, totais e derivações vão em `computed` ou funções puras no componente.
- Use a sintaxe de controle de fluxo nova (`@if`, `@for` com `track`, `@switch`).
- Diferencie 404 (developer sem dados → estado vazio) de outros erros HTTP (estado de erro).
- Teste o service com `HttpTestingController` e os componentes pelo que renderizam em cada estado.
