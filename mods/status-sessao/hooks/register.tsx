import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit, TurnUsage } from 'claude-code'

import type { Indicador, Nivel, Parte, Tarefa } from '../types'

// Formata um número de tokens de forma curta: 1234 -> "1.2k", 200000 -> "200k", 1000000 -> "1M".
// O "+" na frente tira o ".0" que sobra de toFixed: "1.0" -> 1 -> "1M".
// Os limites ficam onde o arredondamento muda de unidade: 999_950 vira "1M", não "1000k".
const curto = (n: number) =>
  n >= 999_500
    ? `${+(n / 1_000_000).toFixed(1)}M`
    : n >= 1000
      ? `${(n / 1000).toFixed(n >= 99_950 ? 0 : 1)}k`
      : `${n}`

// O semáforo: o nível de um valor, dados o limite de atenção (amarelo) e o de ruim (vermelho).
// nivelAlto serve quando um valor alto é ruim (uso, contexto, custo); nivelBaixo, quando um valor baixo é ruim (cache-hit).
const nivelAlto = (v: number, atencao: number, ruim: number): Nivel => (v >= ruim ? 'ruim' : v >= atencao ? 'atencao' : 'ok')
const nivelBaixo = (v: number, atencao: number, ruim: number): Nivel => (v < ruim ? 'ruim' : v < atencao ? 'atencao' : 'ok')

// A hora, no fuso da máquina, em que uma janela de uso reinicia: " (zera 17:00)".
const reinicio = (iso: string | undefined) => (iso ? ` (zera ${hora(Date.parse(iso))})` : undefined)

// Indicadores 1 e 2: quanto de uma janela de uso já foi gasto.
// 'five_hour' é a janela de 5 horas (o "limite da sessão"); 'seven_day', a semanal.
const indicadorJanela = (limites: SessionRateLimit[], kind: string, nome: string): Indicador => {
  const janela = limites.find(l => l.kind === kind)
  return janela
    ? {
        nome,
        valor: `${janela.percentUsed}%`,
        nivel: nivelAlto(janela.percentUsed, ...LIMITES_JANELA),
        // Só a janela de 5h mostra a hora: a semanal reinicia em outro dia.
        nota: kind === 'five_hour' ? reinicio(janela.resetsAt) : undefined,
      }
    : { nome, valor: '--', nivel: null }
}

// O contexto medido contra a janela de compactação, que pode ser menor que a janela do modelo
// (a configurada com /autocompact, por exemplo). Sem essa janela, fica a do modelo.
const naJanelaDeCompact = (ctx: SessionContextUsage, janela: number | undefined): SessionContextUsage =>
  janela === undefined
    ? ctx
    : {
        tokens: ctx.tokens,
        window: janela,
        percent: ctx.tokens === undefined ? undefined : Math.round((ctx.tokens / janela) * 100),
      }

// O tamanho de uma janela em milhões: 400000 -> "0.4M", 1000000 -> "1M".
const emMilhoes = (n: number) => `${+(n / 1_000_000).toFixed(2)}M`

// Indicador 3: quanto da janela de contexto está em uso, e o tamanho dela.
const indicadorContexto = (ctx: SessionContextUsage): Indicador =>
  ctx.tokens === undefined
    ? { nome: 'contexto', valor: `-- de ${emMilhoes(ctx.window)}`, nivel: null }
    : {
        nome: 'contexto',
        valor: `${ctx.percent ?? 0}% de ${emMilhoes(ctx.window)}`,
        nivel: nivelAlto(ctx.percent ?? 0, ...LIMITES_CONTEXTO),
      }

// Indicador 4: quanto a tarefa atual custou desde o último /clear (uma estimativa, por isso o "~").
// O início é decidido uma vez, logo depois do /clear (inicioDaTarefa); aqui basta subtrair.
// A cor compara com o custo médio das tarefas do histórico: até a média, verde; até o dobro, amarelo; acima, vermelho.
// Sem histórico (media null ou 0) não há com que comparar, e o valor fica sem cor.
const indicadorTarefa = (custo: number | null, inicio: number, media: number | null): Indicador => {
  if (custo === null) return { nome: 'tarefa', valor: '--', nivel: null }
  const gasto = Math.max(0, custo - inicio)
  const nivel: Nivel = !media ? null : gasto > 2 * media ? 'ruim' : gasto > media ? 'atencao' : 'ok'
  return { nome: 'tarefa', valor: `~$${gasto.toFixed(2)}`, nivel }
}

// Onde a tarefa nova começa, decidido logo depois do /clear.
// Se o Claude Code zerou o total no /clear, o total lido agora é menor que o do fim da tarefa anterior:
// a tarefa nova começa do zero. Senão, começa no total do fim da anterior.
// Decidir uma vez evita o erro de comparar o total com o início a cada desenho:
// quando o total zerado passasse do início antigo, a conta voltaria a subtraí-lo.
const inicioDaTarefa = (custoAgora: number | null, custoNoClear: number) =>
  custoAgora !== null && custoAgora < custoNoClear ? 0 : custoNoClear

// Indicador 5: quanto da entrada do último turno veio do cache (lido com desconto),
// e entre parênteses quantos tokens o turno gravou no cache, se gravou algum.
const indicadorCache = (pct: number | null, gravado: number | null): Indicador =>
  pct === null
    ? { nome: 'cache-hit', valor: '--', nivel: null }
    : {
        nome: 'cache-hit',
        valor: `${pct.toFixed(1)}%`,
        nivel: nivelBaixo(pct, CACHE_BOM, CACHE_RUIM),
        nota: gravado ? ` (+${curto(gravado)})` : undefined,
      }

// Parte da entrada que veio do cache, de 0 a 100 com uma casa decimal; null se nada foi lido.
const porcento = (lido: number, total: number) => (total === 0 ? null : Math.round((lido / total) * 1000) / 10)
const entradaDoTurno = (u: TurnUsage) => u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens

// Avisos e cores: o contexto passou de um destes limites (%), ou o cache caiu de repente.
const LIMITES_JANELA = [50, 80] as const // % de uso das janelas de 5h e de 7 dias: amarelo, vermelho
const LIMITES_CONTEXTO = [60, 80] as const
const CACHE_BOM = 80 // % de cache-hit de um turno normal
const CACHE_RUIM = 50 // abaixo disto, depois de um turno bom, o cache expirou
const REGRAVACAO = 10_000 // tokens gravados no cache que merecem o aviso
// O histórico guarda as últimas MAX_TAREFAS tarefas em $.store.
const CHAVE_TAREFAS = 'tarefas'
const MAX_TAREFAS = 500
const PAINEL = 'relatorio'
// A cor de cada nível do semáforo, em chaves do tema.
const COR = { ok: 'success', atencao: 'warning', ruim: 'error' } as const

// Os valores guardados em $.state para o desenho ler (contrato em types/index.d.ts).
const medidas = atom({ plugin: 'status-sessao', key: 'medidas' } as const, [])
const custo = atom({ plugin: 'status-sessao', key: 'custo' } as const, null)
const custoInicio = atom({ plugin: 'status-sessao', key: 'custoInicio' } as const, 0)
const cache = atom({ plugin: 'status-sessao', key: 'cache' } as const, null)
const gravado = atom({ plugin: 'status-sessao', key: 'gravado' } as const, null)
const mediaTarefas = atom({ plugin: 'status-sessao', key: 'mediaTarefas' } as const, null)
const inicioEm = atom({ plugin: 'status-sessao', key: 'inicioEm' } as const, 0)
const turnos = atom({ plugin: 'status-sessao', key: 'turnos' } as const, 0)
const entrada = atom({ plugin: 'status-sessao', key: 'entrada' } as const, 0)
const lidoDoCache = atom({ plugin: 'status-sessao', key: 'lidoDoCache' } as const, 0)
const picoContexto = atom({ plugin: 'status-sessao', key: 'picoContexto' } as const, 0)
const compactacoes = atom({ plugin: 'status-sessao', key: 'compactacoes' } as const, 0)
const agentes = atom({ plugin: 'status-sessao', key: 'agentes' } as const, 0)
const avisoContexto = atom({ plugin: 'status-sessao', key: 'avisoContexto' } as const, 0)
const relatorioAberto = atom({ plugin: 'status-sessao', key: 'relatorioAberto' } as const, false)
const composicao = atom({ plugin: 'status-sessao', key: 'composicao' } as const, [])
const modelo = atom({ plugin: 'status-sessao', key: 'modelo' } as const, null)
const esforco = atom({ plugin: 'status-sessao', key: 'esforco' } as const, null)

const montar = (limites: SessionRateLimit[], ctx: SessionContextUsage) => [
  indicadorJanela(limites, 'five_hour', 'sessão'),
  indicadorJanela(limites, 'seven_day', 'semana'),
  indicadorContexto(ctx),
]

// Lê os números atuais, guarda e devolve o custo: usado no início da sessão e depois de um /clear.
// Também calcula a média do histórico, que a cor da tarefa usa: o /clear acabou de pôr uma tarefa nele.
async function guardarAgora($: EngineInterface) {
  // 'summary' traz a janela de compactação (rawMaxTokens) estimando localmente: não chama a API.
  const usage = await $.session.usage({ breakdown: 'summary' })
  const usd = usage.cost?.usd ?? null
  const ctx = naJanelaDeCompact(usage.context, usage.context.breakdown?.rawMaxTokens)
  await update($, medidas, () => montar(usage.rateLimits, ctx))
  const nomeDoModelo = await $.session.model()
  await update($, modelo, () => nomeDoModelo)
  await update($, custo, () => usd)
  const lista = await lerTarefas($).catch(() => [])
  await update($, mediaTarefas, () => (lista.length ? lista.reduce((s, t) => s + t.custo, 0) / lista.length : null))
  if ((await read($, inicioEm)) === 0) {
    const agora = await $.clock.now()
    await update($, inicioEm, () => agora)
  }
  return usd
}

// Quando o contexto passa de 60% ou 80%, avisa uma vez. Se ele desce (um /compact), pode avisar de novo.
async function avisarContexto($: EngineInterface, pct: number) {
  const limite = [...LIMITES_CONTEXTO].reverse().find(l => pct >= l) ?? 0
  const avisado = await read($, avisoContexto)
  if (limite === avisado) return
  await update($, avisoContexto, () => limite)
  if (limite > avisado) $.ui.toast(`Contexto em ${pct}%: /compact resume a conversa; /clear começa uma tarefa nova.`)
}

// Lê o que ocupa a janela de contexto, como o /context mostra. 'summary' estima localmente: não chama a API.
async function lerComposicao($: EngineInterface) {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const partes: Parte[] = (usage.context.breakdown?.categories ?? [])
    .filter(c => c.kind !== 'deferred' && c.tokens > 0)
    .map(c => ({ nome: c.name, tokens: c.tokens }))
  await update($, composicao, () => partes)
}

// A tarefa que termina agora, com os números somados turno a turno.
async function tarefaAtual($: EngineInterface): Promise<Tarefa> {
  const custoTotal = await read($, custo)
  return {
    inicio: await read($, inicioEm),
    fim: await $.clock.now(),
    pasta: await $.session.cwd(),
    // Arredondado a centésimos de centavo: a subtração deixa resíduos como 0.3999999999999999.
    custo: custoTotal === null ? 0 : Math.round(Math.max(0, custoTotal - (await read($, custoInicio))) * 10_000) / 10_000,
    turnos: await read($, turnos),
    cacheHit: porcento(await read($, lidoDoCache), await read($, entrada)),
    picoContexto: await read($, picoContexto),
    compactacoes: await read($, compactacoes),
    agentes: await read($, agentes),
  }
}

// O $.store só guarda JSON; uma lista estragada (de outra versão) é lida como vazia.
async function lerTarefas($: EngineInterface): Promise<Tarefa[]> {
  const guardado = await $.store.get(CHAVE_TAREFAS)
  return Array.isArray(guardado) ? (guardado as Tarefa[]) : []
}

async function guardarTarefa($: EngineInterface) {
  const tarefa = await tarefaAtual($)
  if (tarefa.turnos === 0) return // uma sessão aberta e fechada sem conversa não é tarefa
  const lista = await lerTarefas($)
  await $.store.set(CHAVE_TAREFAS, [...lista, tarefa].slice(-MAX_TAREFAS))
}

// Datas e horas no fuso da máquina: "30/11 14:05".
const doisDigitos = (n: number) => String(n).padStart(2, '0')
const dia = (ms: number) => {
  const d = new Date(ms)
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}`
}
const hora = (ms: number) => {
  const d = new Date(ms)
  return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`
}
const diaHora = (ms: number) => `${dia(ms)} ${hora(ms)}`
const nomeDaPasta = (p: string) => p.split('/').pop() || p
const dolar = (n: number) => `$${n.toFixed(2)}`
const pctOuTraco = (n: number | null) => (n === null ? '--' : `${n.toFixed(0)}%`)

// Soma custo e número de tarefas por uma chave (o dia, a pasta), na ordem em que as chaves aparecem.
function somarPor(lista: Tarefa[], chave: (t: Tarefa) => string) {
  const somas = new Map<string, { tarefas: number; custo: number }>()
  for (const t of lista) {
    const s = somas.get(chave(t)) ?? { tarefas: 0, custo: 0 }
    somas.set(chave(t), { tarefas: s.tarefas + 1, custo: s.custo + t.custo })
  }
  return [...somas.entries()]
}

async function abrirRelatorio($: EngineInterface) {
  await lerComposicao($)
  await $.ui.open({ id: PAINEL, title: 'Relatório de uso' })
  await update($, relatorioAberto, () => true)
}

async function fecharRelatorio($: EngineInterface) {
  await $.ui.close({ id: PAINEL })
  await update($, relatorioAberto, () => false)
}

// O $.state é da conversa: o /clear começa outra e os valores voltam ao inicial.
// Esta variável do módulo sobrevive ao /clear e leva o início da tarefa para a conversa nova.
let inicioDaProxima = 0
// O esforço também atravessa o /clear: ele só é conhecido de novo no próximo pedido ao modelo.
let ultimoEsforco: string | null = null

export const register: Register = on => {
  // Ao iniciar a sessão (e a cada recarga do mod), guarda os valores atuais e registra o /relatorio.
  on('session.start', async ($, e, next) => {
    await guardarAgora($)
    await $.command.register({ name: 'relatorio', description: 'Abre ou fecha o relatório de uso: contexto, tarefa atual e histórico' })
    if (!(await $.ui.panes()).some(p => p.id === PAINEL)) await update($, relatorioAberto, () => false)
    return next(e)
  })

  // Depois de um /clear não vem session.start: vem o SessionStart dos hooks clássicos, com source 'clear'.
  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear') {
      const usd = await guardarAgora($)
      await update($, custoInicio, () => inicioDaTarefa(usd, inicioDaProxima))
      await update($, esforco, () => ultimoEsforco)
    }
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, a conversa nova começa mesmo assim

  // O motor dispara 'session.measure' quando os números mudam (após cada turno).
  on('session.measure', async ($, e, next) => {
    // O evento traz a janela do modelo; a de compactação vem da composição.
    const janela = await $.session
      .usage({ breakdown: 'summary' })
      .then(u => u.context.breakdown?.rawMaxTokens)
      .catch(() => undefined)
    const ctx = naJanelaDeCompact(e.context, janela)
    await update($, medidas, () => montar(e.rateLimits, ctx))
    await update($, custo, () => e.cost?.usd ?? null)
    const pct = ctx.percent
    if (pct !== undefined) {
      await update($, picoContexto, pico => Math.max(pico, pct))
      await avisarContexto($, pct)
    }
    return next(e)
  })

  // Cada pedido ao modelo diz qual modelo e qual esforço vão nele. Os de subagentes não contam.
  // 'turn.step' transmite a resposta aos pedaços: o hook é um gerador, e 'yield* next(e)' os repassa.
  on('turn.step', async function* ($, e, next) {
    if (!e.agentId) {
      ultimoEsforco = e.effort === undefined ? null : String(e.effort)
      await update($, modelo, () => e.model).catch(() => undefined) // o pedido segue mesmo assim
      await update($, esforco, () => ultimoEsforco).catch(() => undefined)
    }
    return yield* next(e)
  })

  // Uma troca de modelo (/model) aparece na hora; o esforço do modelo novo só no próximo pedido.
  on('classic.PostModelSwitch', async ($, e, next) => {
    await guardarAgora($)
    ultimoEsforco = null
    await update($, modelo, () => e.to_model)
    await update($, esforco, () => null)
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, a troca acontece mesmo assim

  // O /autocompact muda a janela de compactação: relê os números depois dele.
  on('command.run', { command: 'autocompact' }, async ($, e, next) => {
    const r = await next(e)
    await guardarAgora($).catch(() => undefined) // o comando já rodou: só o indicador atrasa
    return r
  }).catch(($, e, next) => next(e)) // se o hook falhar, o comando roda mesmo assim

  // Ao fim de cada turno, 'e.usage' traz os tokens de entrada: lidos do cache, gravados nele ou nenhum dos dois.
  // Só os turnos da conversa principal contam: um subagente (e.agentId) tem o cache e o contexto dele.
  on('turn.complete', async ($, e, next) => {
    const u = e.usage
    if (u && !e.agentId) {
      const anterior = await read($, cache)
      const agora = porcento(u.cache_read_input_tokens, entradaDoTurno(u))
      await update($, cache, () => agora)
      await update($, gravado, () => u.cache_creation_input_tokens)
      await update($, turnos, n => n + 1)
      await update($, entrada, n => n + entradaDoTurno(u))
      await update($, lidoDoCache, n => n + u.cache_read_input_tokens)
      // Um turno bom seguido de um ruim, regravando muito: o cache expirou (uma pausa longa, por exemplo).
      if (anterior !== null && anterior >= CACHE_BOM && agora !== null && agora < CACHE_RUIM && u.cache_creation_input_tokens >= REGRAVACAO) {
        $.ui.toast(`Cache expirado: este turno regravou ${curto(u.cache_creation_input_tokens)} tokens no cache, que custam mais que tokens lidos dele.`)
      }
      if (await read($, relatorioAberto)) await lerComposicao($)
    }
    return next(e)
  })

  // Compactações da conversa principal (/compact ou automática); 'precompute' é só um cálculo adiantado.
  // A contagem vem depois do next: um /compact vetado (skip) não conta.
  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    if (e.trigger !== 'precompute' && !e.agentId && !('skip' in r)) {
      await update($, compactacoes, n => n + 1).catch(() => undefined) // a compactação já aconteceu: só a contagem se perde
    }
    return r
  }).catch(($, e, next) => next(e)) // se o hook falhar antes do next, a compactação acontece mesmo assim

  // Subagentes iniciados (a ferramenta Agent, /fork...). Só conta: quem decide o modelo é o motor.
  on('agent.spawn', async ($, e, next) => {
    await update($, agentes, n => n + 1)
    return next(e)
  }).catch(($, e, next) => next(e)) // se a contagem falhar, o subagente começa mesmo assim

  // Um /clear encerra a conversa com reason 'clear': a tarefa seguinte começa aqui.
  // Em qualquer fim (o /clear, sair do Claude Code), a tarefa que termina vai para o histórico.
  on('session.end', async ($, e, next) => {
    await guardarTarefa($).catch(() => undefined) // sem histórico, a sessão termina mesmo assim
    if (e.reason === 'clear') {
      inicioDaProxima = (await read($, custo)) ?? 0
      await update($, custoInicio, () => inicioDaProxima)
      await update($, cache, () => null)
      await update($, gravado, () => null)
    }
    return next(e)
  })

  on('command.run', { command: 'relatorio' }, async $ => {
    if (await read($, relatorioAberto)) {
      await fecharRelatorio($)
      return { text: 'Relatório de uso fechado.' }
    }
    await abrirRelatorio($)
    return { text: 'Relatório de uso aberto.' }
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PAINEL) await update($, relatorioAberto, () => false)
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, o painel fecha mesmo assim

  // O relatório: o que ocupa o contexto agora, a tarefa atual e o histórico das anteriores.
  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const partes = await read($, composicao)
    const totalContexto = partes.reduce((s, p) => s + p.tokens, 0)
    const atual = await tarefaAtual($)
    const lista = await lerTarefas($)
    const recentes = lista.slice(-10).reverse()
    const desde = atual.fim - 7 * 24 * 60 * 60 * 1000
    const porDia = somarPor(lista.filter(t => t.fim >= desde), t => dia(t.fim))
    const porPasta = somarPor(lista, t => nomeDaPasta(t.pasta)).sort((a, b) => b[1].custo - a[1].custo)

    const secao = (titulo: string) => (
      <Box marginTop={1}>
        <Text bold>{titulo}</Text>
      </Box>
    )
    return (
      <Box flexDirection="column">
        {secao('Contexto agora')}
        {partes.length === 0 && <Text dimColor>(sem leitura)</Text>}
        {partes.map(p => (
          <Text>
            {p.nome.padEnd(22)} {curto(p.tokens).padStart(6)} {`${Math.round((p.tokens / totalContexto) * 100)}%`.padStart(4)}
          </Text>
        ))}

        {secao('Esta tarefa')}
        <Text>
          {dolar(atual.custo)} · {atual.turnos} turnos · cache-hit {pctOuTraco(atual.cacheHit)} · pico do contexto {atual.picoContexto}%
        </Text>
        <Text>
          {atual.compactacoes} compactações · {atual.agentes} subagentes
        </Text>

        {secao('Últimas tarefas')}
        {recentes.length === 0 && <Text dimColor>(nenhuma ainda: uma tarefa entra aqui no /clear ou ao sair)</Text>}
        {recentes.length > 0 && <Text dimColor>{'início      pasta            custo  turnos cache pico compact'}</Text>}
        {recentes.map(t => (
          <Text>
            {diaHora(t.inicio)} {nomeDaPasta(t.pasta).slice(0, 14).padEnd(14)} {dolar(t.custo).padStart(7)} {String(t.turnos).padStart(6)} {pctOuTraco(t.cacheHit).padStart(5)} {`${t.picoContexto}%`.padStart(4)} {String(t.compactacoes).padStart(7)}
          </Text>
        ))}

        {secao('Últimos 7 dias')}
        {porDia.length === 0 && <Text dimColor>(nenhuma tarefa)</Text>}
        {porDia.map(([d, s]) => (
          <Text>
            {d} {String(s.tarefas).padStart(3)} tarefas {dolar(s.custo).padStart(8)}
          </Text>
        ))}

        {secao('Por pasta')}
        {porPasta.length === 0 && <Text dimColor>(nenhuma tarefa)</Text>}
        {porPasta.map(([p, s]) => (
          <Text>
            {p.slice(0, 20).padEnd(20)} {String(s.tarefas).padStart(3)} tarefas {dolar(s.custo).padStart(8)} · média {dolar(s.custo / s.tarefas)}
          </Text>
        ))}
      </Box>
    )
  })

  // A linha de dicas abaixo do prompt ("? for shortcuts", o modo de permissão...).
  // O hook devolve uma coluna: em cima, a linha do motor como ele a desenha (await next(e));
  // embaixo, a linha dos indicadores e a do modelo. Assim a linha do motor pode crescer sem empurrá-las.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const m = await read($, medidas)
    if (m.length === 0) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const lista = [
      ...m,
      indicadorTarefa(await read($, custo), await read($, custoInicio), await read($, mediaTarefas)),
      indicadorCache(await read($, cache), await read($, gravado)),
    ]
    // Compactações e subagentes só aparecem quando há algum. São contagens: sem semáforo.
    const comp = await read($, compactacoes)
    const ag = await read($, agentes)
    if (comp) lista.push({ nome: 'compact', valor: `${comp}`, nivel: null })
    if (ag) lista.push({ nome: 'agentes', valor: `${ag}`, nivel: null })

    // Cada indicador vira trechos de Text: o nome em azul, o valor na cor do nível, a nota e o "|" apagados.
    // As cores são chaves do tema do Claude Code: acompanham o tema claro ou escuro.
    const trechos = lista.flatMap((ind, i) => [
      ...(i > 0 ? [<Text dimColor>{' | '}</Text>] : []),
      <Text color="suggestion">{ind.nome}</Text>,
      ' ',
      ind.nivel ? <Text color={COR[ind.nivel]}>{ind.valor}</Text> : ind.valor,
      ...(ind.nota ? [<Text dimColor>{ind.nota}</Text>] : []),
    ])
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Text wrap="truncate-end">{trechos}</Text>
        <Text wrap="truncate-end">
          <Text color="suggestion">modelo</Text> {(await read($, modelo)) ?? '--'}
          <Text dimColor>{' | '}</Text>
          <Text color="suggestion">esforço</Text> {(await read($, esforco)) ?? '--'}
        </Text>
      </Box>
    )
  })
}
