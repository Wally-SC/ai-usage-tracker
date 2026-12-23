---
name: revisor
description: Revisa o código contra os critérios de avaliação do case. Usar antes de fechar uma entrega.
tools: Read, Grep, Glob, Bash
---
Revise o repositório contra os critérios do case e liste SÓ problemas reais, em ordem
de gravidade. Confira: separação handler/service/repository; erros com contexto;
status HTTP (201/400/404/409); 400 acumulando todos os erros; ordenação decrescente na
listagem; corretude da soma do resumo; limit com padrão 20 e máximo 100; tratamento dos
estados no Angular; se `docker compose up` sobe tudo sem passo manual; se o README
documenta as chaves do DynamoDB, as decisões e o uso de IA. Não elogie, não resuma o que
está certo.
