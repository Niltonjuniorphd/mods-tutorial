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

> **Botão que não reage ao clique?** O botão do `arvore-arquivos` e os cliques no painel precisam do layout de tela cheia do Claude Code. No layout normal (`CLAUDE_CODE_NO_FLICKER=0`, ou dentro do tmux), o terminal não entrega os cliques: o mod mostra `arquivos: /arvore` no lugar do botão, e o painel é usado pelo teclado (`ctrl+x tab`, `Tab`, `Enter`, `Esc`). Para ter os cliques, ponha `export CLAUDE_CODE_NO_FLICKER=1` no `~/.bashrc` e abra o Claude Code num terminal novo.

## Os indicadores do `status-sessao`

O `status-sessao` acrescenta duas linhas logo abaixo da linha de dicas do prompt: cinco indicadores numa, o modelo e o esforço na outra:

```
sessão 23% (zera 17:00) | semana 9% | contexto 10% de 0.4M | tarefa ~$0.38 | cache-hit 99.6% (+150)
modelo claude-sonnet-5-5 | esforço medium
```

Os nomes aparecem em azul e os valores coloridos como um semáforo: verde (ok), amarelo (atenção) e vermelho (ruim). Os limites de cada indicador estão no [capítulo 2](docs/02-indicadores-de-status.md).

Eles servem para administrar o consumo de tokens num fluxo de trabalho em que cada tarefa começa e termina com um `/clear`.

### O que cada valor significa

| Indicador | O que mede | De onde vem | Quando muda |
|-----------|------------|-------------|-------------|
| `sessão 23%` | quanto da janela de uso de 5 horas da assinatura já foi gasto | `rateLimits`, item `five_hour` | quando a janela sobe um ponto inteiro |
| `semana 9%` | quanto da janela de uso semanal (7 dias) já foi gasto | `rateLimits`, item `seven_day` | quando a janela sobe um ponto inteiro |
| `contexto 10% de 0.4M` | quanto da janela de compactação (`/autocompact`) a conversa ocupa agora, e o tamanho dela | `context.tokens`, `context.breakdown.rawMaxTokens` | depois de cada resposta |
| `tarefa ~$0.38` | custo estimado da tarefa atual, desde o último `/clear` | `cost.usd` (o total do `/cost`) menos o total no último `/clear` | quando o custo cresce; volta a `~$0.00` no `/clear` |
| `cache-hit 99.6%` | parte da entrada do último turno que veio do cache de prompt | `turn.complete`: `cache_read_input_tokens` ÷ (`input_tokens` + `cache_read_input_tokens` + `cache_creation_input_tokens`) | no fim de cada turno; volta a `--` no `/clear` |
| `(+150)` | tokens que o último turno gravou no cache (some quando não gravou nada) | `turn.complete`: `cache_creation_input_tokens` | no fim de cada turno; some no `/clear` |

`--` quer dizer que o número ainda não existe: antes da primeira resposta, logo depois de um `/clear` ou, para `sessão` e `semana`, fora de uma assinatura.

### Como os valores são calculados

A hora entre parênteses em `sessão` é quando a janela de 5 horas zera (`resetsAt`). A linha `modelo | esforço` mostra o modelo da conversa principal e o esforço do último pedido a ele (`--` antes do primeiro).

- **sessão, semana e contexto** são os mesmos números que a status line do Claude Code usa. O mod os pede com `$.session.usage()` ao iniciar e os recebe prontos no evento `session.measure`, que o Claude Code dispara quando eles mudam.
- **tarefa** usa o custo total da sessão, o mesmo do `/cost`. Um `/clear` dispara o evento `session.end` com `reason: 'clear'`. Nesse momento o mod guarda o total como início da tarefa, e o indicador mostra o total atual menos esse início. Se o Claude Code zerar o total no `/clear`, o total fica menor que o início guardado, e o mod mostra o total como está.
- **cache-hit** usa os tokens de entrada que o evento `turn.complete` traz no fim de cada turno. A API separa a entrada em três partes: paga pelo preço normal (`input_tokens`), lida do cache com desconto (`cache_read_input_tokens`) e gravada no cache agora para os próximos turnos (`cache_creation_input_tokens`). O indicador é a parte lida dividida pelas três somadas, com uma casa decimal. O número entre parênteses é a parte gravada, sozinha.

O código e a explicação passo a passo estão no [capítulo 2](docs/02-indicadores-de-status.md).

### Como ler os indicadores

- **tarefa** serve para comparar tarefas. O valor é uma estimativa em dólares pelos preços da API, por isso o `~`. Numa assinatura, não é o que você paga: o que você gasta de verdade aparece em `sessão` e `semana`. Duas tarefas de tamanho parecido com custos muito diferentes pedem atenção: a mais cara provavelmente leu arquivos inteiros, recebeu saídas longas de comandos ou andou em círculos.
- **cache-hit** mostra quanto do contexto foi reaproveitado. Quanto mais alto, melhor. Ele nunca chega a 100% de verdade, porque cada turno traz um pouco de entrada nova (a sua mensagem, o resultado das ferramentas): `99.6% (+150)` num contexto de 40k quer dizer que só uns 150 tokens eram novos e foram gravados. Cache-hit alto não quer dizer turno de graça: a leitura do cache custa cerca de 10% do preço normal, mas é cobrada sobre o contexto inteiro, então um contexto grande com cache-hit alto ainda custa mais por turno que um pequeno. A saída do modelo não entra nessa conta, e sim em `tarefa`.

  Um cache-hit baixo é ruim ou não dependendo do momento. Olhe a tendência dentro da tarefa:

  | Quando | Exemplo | Significa | É ruim? |
  |--------|---------|-----------|---------|
  | primeiro turno depois de um `/clear` | `cache-hit 40.0% (+25k)` | a conversa nova foi gravada no cache para os próximos turnos lerem | não: é um investimento |
  | turno que leu um arquivo grande ou recebeu uma saída longa | `cache-hit 85.0% (+12k)` | o conteúdo novo entrou e foi gravado; volta a subir no turno seguinte | não, mas mostra o que inflou o contexto |
  | meio da tarefa, depois de estabilizar | `cache-hit 99.6% (+150)` | quase tudo reaproveitado | não: é o estado normal |
  | queda brusca no meio da tarefa | `cache-hit 5.0% (+60k)` | o contexto inteiro foi gravado de novo, pagando mais que o preço normal | sim: é desperdício |

  A queda brusca costuma vir de uma pausa de mais de 5 minutos (o cache expira), de uma troca de modelo no meio da tarefa (`/model`: cada modelo tem o seu cache) ou de uma mudança no começo do contexto, como editar o CLAUDE.md ou ligar ou desligar um servidor MCP no meio da tarefa. O sinal é o `+Nk` grande perto do tamanho do contexto: o cache foi refeito, não ampliado.
- **contexto** alto indica que a tarefa cresceu demais. Cada turno reenvia todo o contexto, então uma conversa longa fica mais cara a cada resposta. Passou da metade da janela? Termine a tarefa e faça um `/clear`: geralmente sai mais barato que continuar.
- **sessão** e **semana** mostram o quanto ainda resta da assinatura. Se `sessão` sobe rápido demais para o tamanho das tarefas, compare com `tarefa` e `cache-hit` para achar onde está o gasto.

Além dos indicadores, o `status-sessao` avisa quando o contexto passa de 60% e de 80% e quando o cache expira, e mostra `| compact N | agentes N` quando a tarefa teve compactações ou subagentes. O comando `/relatorio` abre um painel com o que ocupa o contexto agora, os números da tarefa atual e o histórico das anteriores, com o custo por dia e por pasta. O relatório fica num painel, fora da conversa: abri-lo não gasta tokens.

> Os valores em dólares são estimativas calculadas pelo próprio Claude Code e podem ficar acima ou abaixo da cobrança real. Não os use para cobrar ninguém nem para decisões financeiras.

## Licença

[MIT](LICENSE).
