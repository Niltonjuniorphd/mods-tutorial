# Tutorial: mods para o Claude Code no terminal

Um passo a passo de como **criar mods** que mudam a interface do Claude Code no terminal e, depois, como **distribuí-los pelo GitHub**.

Cada capítulo constrói um mod pequeno e explica cada arquivo e cada pasta que ele usa.

## Capítulos

| # | Capítulo | Mod | Estado |
|---|----------|-----|--------|
| 1 | [Anatomia de um mod](docs/01-anatomia-de-um-mod.md) | — | pronto |
| 2 | [Indicadores de status abaixo do prompt](docs/02-indicadores-de-status.md) | [`mods/status-sessao`](mods/status-sessao) | pronto |
| 3 | [Painel lateral com a árvore de arquivos](docs/03-painel-arvore-de-arquivos.md) | [`mods/arvore-arquivos`](mods/arvore-arquivos) | pronto |
| 4 | [Distribuir um mod pelo GitHub](docs/04-distribuir-no-github.md) | todos (via [`marketplace.json`](.claude-plugin/marketplace.json)) | pronto |

## Estrutura do repositório

```
mods-tutorial/
├── .claude-plugin/
│   └── marketplace.json  ← lista os mods para instalação pelo GitHub
├── README.md          ← você está aqui
├── docs/              ← o texto do tutorial, um arquivo por capítulo
└── mods/              ← o código de cada mod, uma pasta por mod
    ├── status-sessao/
    └── arvore-arquivos/
```

## Como experimentar um mod

Rode a partir da raiz do repositório:

```bash
claude --plugin-dir mods/status-sessao
```

Para carregar mais de um mod, repita o `--plugin-dir`. O mod fica carregado só nessa sessão. Quando você salva um arquivo do mod, a sessão recarrega o mod sozinha.

## Instalar os mods

Digite no prompt de uma sessão do Claude Code no terminal:

```
/plugin install status-sessao --marketplace Niltonjuniorphd/mods-tutorial
/plugin install arvore-arquivos --marketplace Niltonjuniorphd/mods-tutorial
```

Responda `y` para adicionar o marketplace e aperte Enter para o escopo **user**. Num shell, use `claude plugin install <mod> --marketplace Niltonjuniorphd/mods-tutorial`.

## Os indicadores do `status-sessao`

O `status-sessao` acrescenta cinco indicadores no fim da linha de dicas abaixo do prompt:

```
sessão 23% | semana 9% | contexto 41.2k/200k (21%) | tarefa ~$0.38 | cache 94%
```

Eles servem para administrar o consumo de tokens num fluxo de trabalho em que cada tarefa começa e termina com um `/clear`.

### O que cada valor significa

| Indicador | O que mede | De onde vem | Quando muda |
|-----------|------------|-------------|-------------|
| `sessão 23%` | quanto da janela de uso de 5 horas da assinatura já foi gasto | `rateLimits`, item `five_hour` | quando a janela sobe um ponto inteiro |
| `semana 9%` | quanto da janela de uso semanal (7 dias) já foi gasto | `rateLimits`, item `seven_day` | quando a janela sobe um ponto inteiro |
| `contexto 41.2k/200k (21%)` | tokens que a conversa ocupa agora, do tamanho da janela de contexto do modelo | `context.tokens`, `context.window`, `context.percent` | depois de cada resposta |
| `tarefa ~$0.38` | custo estimado da tarefa atual, desde o último `/clear` | `cost.usd` (o total do `/cost`) menos o total no último `/clear` | quando o custo cresce; volta a `~$0.00` no `/clear` |
| `cache 94%` | parte da entrada do último turno que veio do cache de prompt | `turn.complete`: `cache_read_input_tokens` ÷ (`input_tokens` + `cache_read_input_tokens` + `cache_creation_input_tokens`) | no fim de cada turno; volta a `--` no `/clear` |

`--` quer dizer que o número ainda não existe: antes da primeira resposta, logo depois de um `/clear` ou, para `sessão` e `semana`, fora de uma assinatura.

### Como os valores são calculados

- **sessão, semana e contexto** são os mesmos números que a status line do Claude Code usa. O mod os pede com `$.session.usage()` ao iniciar e os recebe prontos no evento `session.measure`, que o Claude Code dispara quando eles mudam.
- **tarefa** usa o custo total da sessão, o mesmo do `/cost`. Um `/clear` dispara o evento `session.end` com `reason: 'clear'`. Nesse momento o mod guarda o total como início da tarefa, e o indicador mostra o total atual menos esse início. Se o Claude Code zerar o total no `/clear`, o total fica menor que o início guardado, e o mod mostra o total como está.
- **cache** usa os tokens de entrada que o evento `turn.complete` traz no fim de cada turno. A API separa a entrada em três partes: paga pelo preço normal (`input_tokens`), lida do cache com desconto (`cache_read_input_tokens`) e gravada no cache agora para os próximos turnos (`cache_creation_input_tokens`). O indicador é a parte lida dividida pelas três somadas, arredondada para um inteiro.

O código e a explicação passo a passo estão no [capítulo 2](docs/02-indicadores-de-status.md).

### Como ler os indicadores

- **tarefa** serve para comparar tarefas. O valor é uma estimativa em dólares pelos preços da API, por isso o `~`. Numa assinatura, não é o que você paga: o que você gasta de verdade aparece em `sessão` e `semana`. Duas tarefas de tamanho parecido com custos muito diferentes pedem atenção: a mais cara provavelmente leu arquivos inteiros, recebeu saídas longas de comandos ou andou em círculos.
- **cache** perto de 100% é o normal no meio de uma tarefa: o contexto é reaproveitado com desconto a cada turno. O primeiro turno depois de um `/clear` é naturalmente mais baixo, porque a conversa nova ainda não está no cache. Um valor baixo no meio da tarefa quer dizer que o contexto foi pago de novo por inteiro, em geral depois de uma pausa de mais de 5 minutos (o cache expira) ou de uma troca de modelo.
- **contexto** alto indica que a tarefa cresceu demais. Cada turno reenvia todo o contexto, então uma conversa longa fica mais cara a cada resposta. Passou da metade da janela? Termine a tarefa e faça um `/clear`: geralmente sai mais barato que continuar.
- **sessão** e **semana** mostram o quanto ainda resta da assinatura. Se `sessão` sobe rápido demais para o tamanho das tarefas, compare com `tarefa` e `cache` para achar onde está o gasto.

> Os valores em dólares são estimativas calculadas pelo próprio Claude Code e podem ficar acima ou abaixo da cobrança real. Não os use para cobrar ninguém nem para decisões financeiras.

## Licença

[MIT](LICENSE).
