import { atom, read, update } from 'claude-code'
import type { EngineInterface, FsEntry, Register, Timer } from 'claude-code'

import type { Alterado, Branch, Git, Linha, Visto } from '../types'

const PAINEL = 'arvore'
const TITULO = 'Arquivos'
// O segundo painel: o conteúdo ou o diff do arquivo escolhido. Com dois painéis, cada um vira uma aba.
const VISTA = 'arquivo'
// Sempre escondidas, mesmo fora de um repositório git.
const IGNORAR = new Set(['.git', 'node_modules'])
const COR: Record<Exclude<Git, 'ignorado'>, string> = { modificado: 'yellow', novo: 'green', 'mudou-dentro': 'yellow' }
// Com o painel aberto, a árvore e o git são relidos a cada INTERVALO ms (um git pull, um editor externo).
const INTERVALO = 5000
// A pré-visualização lê no máximo LIMITE bytes: um painel desenha até 100 mil caracteres.
const LIMITE = 100_000
// Fora da tela cheia (CLAUDE_CODE_NO_FLICKER=0, tmux), o terminal não entrega cliques ao Claude Code:
// os botões só respondem pelo teclado, e o painel abre acima do prompt em vez de ao lado.
const DICA_TELA_CHEIA = 'Para o painel ao lado e cliques do mouse, inicie o Claude Code com CLAUDE_CODE_NO_FLICKER=1.'

// Valores guardados em $.state: quem desenha lê com read(), quem muda usa update().
const estaAberto = atom({ plugin: 'arvore-arquivos', key: 'estaAberto' } as const, false)
const raiz = atom({ plugin: 'arvore-arquivos', key: 'raiz' } as const, '')
const abertas = atom({ plugin: 'arvore-arquivos', key: 'abertas' } as const, [])
// shape: uma lista guardada pela 0.2.0 (sem `caminho`) é lida como [] e não quebra o desenho.
const linhas = atom({ plugin: 'arvore-arquivos', key: 'linhas' } as const, [], { shape: 'linhas-2' })
const alterados = atom({ plugin: 'arvore-arquivos', key: 'alterados' } as const, [])
const branch = atom({ plugin: 'arvore-arquivos', key: 'branch' } as const, null)
const soAlterados = atom({ plugin: 'arvore-arquivos', key: 'soAlterados' } as const, false)
const visto = atom({ plugin: 'arvore-arquivos', key: 'visto' } as const, null)

// Compara dois valores do $.state: só se grava o que mudou, e a releitura periódica não redesenha o painel à toa.
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

type InfoGit = { estados: Map<string, Git>; alterados: Alterado[]; branch?: Branch }

// Roda o git só para ler, sem efeitos fora do esperado:
// - core.fsmonitor=false: um .git/config pode mandar o git rodar um programa a cada status;
// - GIT_OPTIONAL_LOCKS=0: o status não grava o .git/index, então não briga com um git da pessoa;
// - timeoutMs: um git lento (repositório enorme, ou em /mnt/c no WSL) não segura o painel por 30 s.
// O $.process.run rejeita quando o git não inicia (fora do PATH) ou passa do tempo:
// nesses casos devolve undefined, e a árvore aparece sem as cores do git.
async function rodarGit($: EngineInterface, pasta: string, args: string[]) {
  try {
    const saida = await $.process.run(['git', '-c', 'core.fsmonitor=false', ...args], {
      cwd: pasta,
      env: { GIT_OPTIONAL_LOCKS: '0' },
      timeoutMs: 4000,
    })
    return saida.exitCode === 0 ? saida.stdout : undefined
  } catch {
    return undefined
  }
}

// Lê a primeira linha do status com --branch, sem o "## ":
// "main...origin/main [ahead 1, behind 2]", "main", "No commits yet on main", "HEAD (no branch)".
function lerBranch(cabecalho: string): Branch {
  const nome = /^(?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.\S+)?(?: \[.*\])?$/.exec(cabecalho)?.[1] ?? cabecalho
  const numero = (re: RegExp) => Number(re.exec(cabecalho)?.[1] ?? 0)
  return { nome, aFrente: numero(/ahead (\d+)/), atras: numero(/behind (\d+)/) }
}

// Pergunta ao git, numa chamada só, a branch e o que está ignorado, modificado ou novo.
// O próprio git lê todos os .gitignore. Fora de um repositório, ou se o git falhar, devolve undefined.
async function lerGit($: EngineInterface, pasta: string): Promise<InfoGit | undefined> {
  // Onde a pasta da sessão fica dentro do repositório: '' na raiz, 'mods/' numa subpasta.
  const topo = await rodarGit($, pasta, ['rev-parse', '--show-prefix'])
  if (topo === undefined) return undefined
  const prefixoGit = topo.trim()

  // O "-- ." limita a resposta à pasta da sessão; os caminhos continuam relativos à raiz do repositório.
  const status = await rodarGit($, pasta, ['status', '--porcelain', '-z', '--branch', '--ignored', '--', '.'])
  if (status === undefined) return undefined

  const info: InfoGit = { estados: new Map(), alterados: [] }
  // Com -z, cada item é "XY caminho" seguido de \0. Com --branch, o primeiro é "## branch".
  const itens = status.split('\0')
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i]
    if (!item) continue
    if (item.startsWith('## ')) {
      info.branch = lerBranch(item.slice(3))
      continue
    }
    const xy = item.slice(0, 2)
    if (/[RC]/.test(xy)) i++ // renomeado/copiado: o item seguinte é o nome antigo
    const doRepositorio = item.slice(3).replace(/\/$/, '')
    if (!doRepositorio.startsWith(prefixoGit)) continue
    // Monta o caminho a partir da pasta da sessão, a mesma que o $.fs.list percorre.
    const relativo = doRepositorio.slice(prefixoGit.length)
    const absoluto = `${pasta}/${relativo}`

    if (xy === '!!') {
      info.estados.set(absoluto, 'ignorado') // não entra em alterados nem marca as pastas acima
      continue
    }
    const git = xy === '??' || xy[0] === 'A' ? 'novo' : 'modificado'
    info.estados.set(absoluto, git)
    info.alterados.push({ caminho: item.endsWith('/') ? `${relativo}/` : relativo, git })

    // Marca as pastas acima, para a mudança aparecer mesmo com elas recolhidas.
    for (let pai = absoluto.slice(0, absoluto.lastIndexOf('/')); pai.length > pasta.length; pai = pai.slice(0, pai.lastIndexOf('/'))) {
      if (!info.estados.has(pai)) info.estados.set(pai, 'mudou-dentro')
    }
  }
  info.alterados.sort((a, b) => a.caminho.localeCompare(b.caminho))
  return info
}

type Contexto = { raiz: string; abertas: Set<string>; git?: InfoGit }

// Percorre as pastas e devolve uma linha por item, já com os traços da árvore.
// Só desce nas pastas que a pessoa abriu.
async function montarArvore($: EngineInterface, ctx: Contexto, relativa = '', prefixo = '', herdado?: Git): Promise<Linha[]> {
  const absoluta = relativa ? `${ctx.raiz}/${relativa}` : ctx.raiz
  let lidos: FsEntry[]
  try {
    lidos = await $.fs.list(absoluta)
  } catch {
    return [] // pasta sem permissão de leitura, ou apagada no meio da leitura: aparece vazia
  }
  const itens = lidos
    .filter(item => !IGNORAR.has(item.name))
    .sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || a.name.localeCompare(b.name))

  const resultado: Linha[] = []
  for (const [i, item] of itens.entries()) {
    const ehUltimo = i === itens.length - 1
    const ehPasta = item.kind === 'dir'
    const caminho = relativa ? `${relativa}/${item.name}` : item.name
    const estaAberta = ehPasta && ctx.abertas.has(caminho)
    // Dentro de uma pasta nova ou ignorada, o git lista só a pasta: os filhos herdam o estado.
    // Um item ignorado dentro de uma pasta nova é listado à parte e continua ignorado.
    const proprio = ctx.git?.estados.get(`${absoluta}/${item.name}`)
    const git = proprio === 'ignorado' ? proprio : (herdado ?? proprio)

    resultado.push({ prefixo: prefixo + (ehUltimo ? '└── ' : '├── '), nome: item.name, caminho, ehPasta, estaAberta, git })
    if (estaAberta) {
      const filhos = await montarArvore($, ctx, caminho, prefixo + (ehUltimo ? '    ' : '│   '), git === 'novo' || git === 'ignorado' ? git : undefined)
      resultado.push(...filhos)
    }
  }
  return resultado
}

// Conta as leituras: se duas se cruzam (um clique durante o fim de um turno), só a mais nova grava.
let leitura = 0

// Lê o disco e o git de novo e guarda o resultado; o painel se redesenha sozinho.
async function atualizar($: EngineInterface) {
  const esta = ++leitura
  const pasta = await $.session.cwd()
  const git = await lerGit($, pasta)
  const ctx: Contexto = { raiz: pasta, abertas: new Set(await read($, abertas)), git }
  const novas = await montarArvore($, ctx)
  if (esta !== leitura) return // uma leitura mais nova começou depois desta: ela grava
  const mudancas = git?.alterados ?? []
  const novaBranch = git?.branch ?? null
  if ((await read($, raiz)) !== pasta) await update($, raiz, () => pasta)
  if (!igual(await read($, linhas), novas)) await update($, linhas, () => novas)
  if (!igual(await read($, alterados), mudancas)) await update($, alterados, () => mudancas)
  if (!igual(await read($, branch), novaBranch)) await update($, branch, () => novaBranch)
}

// Abre a pasta se estava fechada, fecha se estava aberta.
async function alternarPasta($: EngineInterface, caminho: string) {
  await update($, abertas, lista => (lista.includes(caminho) ? lista.filter(c => c !== caminho) : [...lista, caminho]))
  await atualizar($)
}

// Escreve @caminho no prompt, onde está o cursor, para a pessoa pedir algo sobre o arquivo.
async function mencionar($: EngineInterface, caminho: string) {
  const mencao = caminho.includes(' ') ? `@"${caminho}"` : `@${caminho}`
  await $.prompt.fill({ text: `${mencao} `, mode: 'insert' })
}

// Lê o diff do arquivo contra o último commit (o que está e o que não está no stage).
// Devolve só a partir do primeiro "@@": o cabeçalho "diff --git ... index ..." não é um trecho de diff.
// undefined quando não há trecho: arquivo binário, repositório sem commits ou git que falhou.
async function lerDiff($: EngineInterface, pasta: string, caminho: string) {
  // --no-ext-diff e --no-textconv: o .git/config não escolhe um programa para rodar aqui.
  const saida = await rodarGit($, pasta, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--', caminho])
  const inicio = saida?.indexOf('@@') ?? -1
  return saida !== undefined && inicio >= 0 ? saida.slice(inicio, inicio + LIMITE) : undefined
}

// Lê o começo do arquivo (até LIMITE bytes) e diz se foi cortado ou se é binário.
async function lerConteudo($: EngineInterface, absoluto: string): Promise<Pick<Visto, 'texto' | 'aviso'>> {
  try {
    const { size } = await $.fs.stat(absoluto)
    const texto = await $.fs.read(absoluto, { length: LIMITE })
    if (texto.includes('\0')) return { texto: '', aviso: 'Arquivo binário: não há texto para mostrar.' }
    if (size > LIMITE) return { texto, aviso: `Mostrando os primeiros ${LIMITE / 1000} kB de ${Math.round(size / 1000)} kB.` }
    return { texto }
  } catch {
    return { texto: '', aviso: 'Não foi possível ler o arquivo.' }
  }
}

// Monta a pré-visualização de um arquivo: o diff se ele está modificado, senão o conteúdo.
async function carregarVisto($: EngineInterface, caminho: string, modo?: Visto['modo']): Promise<Visto> {
  const pasta = (await read($, raiz)) || (await $.session.cwd())
  const temDiff = (await read($, alterados)).some(a => a.caminho === caminho && a.git === 'modificado')
  if ((modo ?? (temDiff ? 'diff' : 'conteudo')) === 'diff') {
    const diff = await lerDiff($, pasta, caminho)
    if (diff !== undefined) return { caminho, modo: 'diff', texto: diff, temDiff }
  }
  return { caminho, modo: 'conteudo', temDiff, ...(await lerConteudo($, `${pasta}/${caminho}`)) }
}

// Abre (ou troca) a pré-visualização. O foco vai para ela: as setas rolam o texto e as teclas c e d respondem.
async function verArquivo($: EngineInterface, caminho: string, modo?: Visto['modo']) {
  await update($, visto, () => null) // some o arquivo anterior enquanto o novo é lido
  await $.ui.open({ id: VISTA, title: caminho.split('/').pop() || caminho, focus: true })
  ligarRelogio($)
  const novo = await carregarVisto($, caminho, modo)
  await update($, visto, () => novo)
}

// Relê o arquivo aberto, no mesmo modo: o Claude ou um editor podem tê-lo mudado.
async function releVisto($: EngineInterface) {
  const atual = await read($, visto)
  if (!atual) return
  const novo = await carregarVisto($, atual.caminho, atual.modo)
  // Só grava se o arquivo ainda é o mesmo: a pessoa pode ter aberto outro durante a leitura.
  if ((await read($, visto))?.caminho === atual.caminho && !igual(atual, novo)) await update($, visto, () => novo)
}

// A releitura periódica: um só relógio, que só roda com um dos painéis aberto.
let relogio: Timer | undefined
let relendo = false

function ligarRelogio($: EngineInterface) {
  if (relogio) return
  relogio = $.clock.every(INTERVALO, () => {
    if (relendo) return // a releitura anterior ainda não terminou (git lento): pula esta
    relendo = true
    reler($).finally(() => (relendo = false))
  })
}

function desligarRelogio() {
  relogio?.cancel()
  relogio = undefined
}

async function reler($: EngineInterface) {
  try {
    const arvoreAberta = await read($, estaAberto)
    const arquivoAberto = (await read($, visto)) !== null
    if (!arvoreAberta && !arquivoAberto) return desligarRelogio()
    await atualizar($)
    if (arquivoAberto) await releVisto($)
  } catch {
    // uma falha numa releitura não derruba o relógio: a próxima tenta de novo
  }
}

async function abrir($: EngineInterface) {
  await atualizar($)
  await $.ui.open({ id: PAINEL, title: TITULO })
  await update($, estaAberto, () => true)
  ligarRelogio($)
}

async function fechar($: EngineInterface) {
  await $.ui.close({ id: PAINEL })
  await update($, estaAberto, () => false)
}

// O topo do painel: "main ↑1 ↓2 · 3 modificados · 1 novo".
function resumo(b: Branch | null, lista: Alterado[]) {
  const partes: string[] = []
  if (b) partes.push(`${b.nome}${b.aFrente ? ` ↑${b.aFrente}` : ''}${b.atras ? ` ↓${b.atras}` : ''}`)
  const mod = lista.filter(a => a.git === 'modificado').length
  const novos = lista.length - mod
  if (b) partes.push(lista.length === 0 ? 'sem mudanças' : `${mod} modificado${mod === 1 ? '' : 's'} · ${novos} novo${novos === 1 ? '' : 's'}`)
  return partes.join(' · ')
}

// O $.state é da conversa: o /clear começa outra, o painel fecha e estaAberto volta a false.
// Esta variável do módulo sobrevive ao /clear e lembra se o painel deve voltar.
let reabrirDepoisDoClear = false

export const register: Register = on => {
  // 1. Registra o comando /arvore.
  //    Numa recarga do mod o painel pode ter sumido sem ui.close: o botão confere se ele ainda existe.
  //    A recarga também zera as variáveis do módulo, o relógio entre elas: se um painel está aberto, liga de novo.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'arvore', description: 'Abre ou fecha o painel com a árvore de arquivos' })
    const paineis = await $.ui.panes()
    if (!paineis.some(p => p.id === PAINEL)) await update($, estaAberto, () => false)
    if (!paineis.some(p => p.id === VISTA)) await update($, visto, () => null)
    if (paineis.some(p => p.id === PAINEL || p.id === VISTA)) ligarRelogio($)
    return next(e)
  })

  on('command.run', { command: 'arvore' }, async ($, e) => {
    if (await read($, estaAberto)) {
      await fechar($)
      return { text: 'Painel de arquivos fechado.' }
    }
    await abrir($)
    // isFullscreen é false fora da tela cheia e também sem terminal (claude -p): nos dois casos vai a dica.
    // O ?. só protege contra um motor antigo que não mande presentation: aí trata como tela cheia.
    if (e.presentation?.isFullscreen !== false) return { text: 'Painel de arquivos aberto.' }
    // Sem cliques: explica como usar o painel pelo teclado e como ter a tela cheia.
    return { text: `Painel de arquivos aberto acima do prompt. Use ctrl+x tab para entrar nele, Tab para andar e Enter para abrir uma pasta ou ver um arquivo. ${DICA_TELA_CHEIA}` }
  })

  // 2. O botão: uma etiqueta azul à direita, na segunda linha abaixo do prompt.
  //    Esse lugar (SessionMode) é onde o Claude Code escreve os modos, como "focus".
  //    O botão desce uma linha: a primeira fica livre para o que o Claude Code mostra ali.
  //    Fora da tela cheia o clique não chega: no lugar do botão vai uma dica com o comando.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const aberto = await read($, estaAberto)
    const controle =
      e.viewport?.isFullscreen === false ? (
        <Text dimColor>{aberto ? 'arquivos: ctrl+x tab' : 'arquivos: /arvore'}</Text>
      ) : (
        <Button key="alternar" plain onPress={() => (aberto ? fechar($) : abrir($))}>
          <Text color="white" backgroundColor="blue">
            {aberto ? ' ✕ arquivos ' : ' ≡ arquivos '}
          </Text>
        </Button>
      )

    // Com um modo ligado, ele ocupa a primeira linha e o botão fica embaixo.
    // Sem modo, uma linha em branco ocupa o lugar dele e mantém o botão na segunda.
    return (
      <Box flexDirection="column" alignItems="flex-end">
        {e.props.modes.length === 0 && <Text> </Text>}
        {await next(e)}
        {controle}
      </Box>
    )
  })

  // 3. O painel: cada pasta é um botão que abre ou fecha; cada arquivo, um botão que abre a pré-visualização.
  //    Com o filtro ligado, no lugar da árvore vai a lista dos arquivos modificados e novos.
  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const pasta = await read($, raiz)
    const lista = await read($, linhas)
    const mudancas = await read($, alterados)
    const filtro = await read($, soAlterados)
    const topo = resumo(await read($, branch), mudancas)
    const nomeDaRaiz = pasta.split('/').pop() || pasta

    const arvore = (
      <Box flexDirection="column">
        {lista.length === 0 && <Text dimColor>(pasta vazia)</Text>}
        {lista.map(l => (
          <Box>
            <Text dimColor>{l.prefixo}</Text>
            {l.ehPasta ? (
              <Button key={`pasta:${l.caminho}`} plain onPress={() => alternarPasta($, l.caminho)}>
                <Text bold={l.git !== 'ignorado'} dimColor={l.git === 'ignorado'} color={l.git === 'novo' ? 'green' : 'blue'}>
                  {l.estaAberta ? '▾ ' : '▸ '}{l.nome}/
                </Text>
                {l.git === 'mudou-dentro' && <Text color="yellow"> •</Text>}
              </Button>
            ) : (
              <Button key={`arquivo:${l.caminho}`} plain onPress={() => verArquivo($, l.caminho)}>
                <Text dimColor={l.git === 'ignorado'} color={l.git && l.git !== 'ignorado' ? COR[l.git] : undefined}>{l.nome}</Text>
              </Button>
            )}
          </Box>
        ))}
      </Box>
    )

    // Uma pasta nova ("src/") aparece, mas não abre: o git a lista inteira, sem os arquivos de dentro.
    const soMudancas = (
      <Box flexDirection="column">
        {mudancas.length === 0 && <Text dimColor>(nenhum arquivo modificado ou novo)</Text>}
        {mudancas.map(a =>
          a.caminho.endsWith('/') ? (
            <Text color={COR[a.git]}>{a.caminho}</Text>
          ) : (
            <Button key={`arquivo:${a.caminho}`} plain onPress={() => verArquivo($, a.caminho)}>
              <Text color={COR[a.git]}>{a.caminho}</Text>
            </Button>
          ),
        )}
      </Box>
    )

    return (
      <Box flexDirection="column">
        <Text bold>{nomeDaRaiz}/</Text>
        {topo !== '' && <Text dimColor>{topo}</Text>}
        {filtro ? soMudancas : arvore}
        <Box marginTop={1} flexDirection="column">
          <Text dimColor>pasta: abre/fecha · arquivo: mostra o conteúdo ou o diff</Text>
          {e.viewport?.isFullscreen === false && (
            <Text dimColor>sem mouse: ctrl+x tab entra · Tab anda · Enter escolhe · Esc sai</Text>
          )}
          <Text dimColor>
            <Text color="yellow">modificado</Text> · <Text color="green">novo</Text> · ignorado
          </Text>
        </Box>
        <Box marginTop={1} gap={1}>
          <Button key="atualizar" label="Atualizar" hotkey="r" onPress={() => atualizar($)} />
          <Button
            key="filtro"
            label={filtro ? 'Árvore completa' : 'Só alterados'}
            hotkey="a"
            onPress={() => update($, soAlterados, f => !f)}
          />
        </Box>
      </Box>
    )
  })

  // 4. A pré-visualização: o diff de um arquivo modificado, ou o conteúdo com números de linha.
  //    Os botões ficam no topo, para não sumirem rolando um arquivo longo.
  on('ui.render', { component: 'Pane', requestId: VISTA }, async ($, e) => {
    const { Box, Button, Code, Text } = $.ui.resolve(e)
    const v = await read($, visto)
    if (!v) return <Text dimColor>Lendo…</Text>

    return (
      <Box flexDirection="column">
        <Text bold>{v.caminho}</Text>
        <Box gap={1} marginBottom={1}>
          <Button key="citar" label="Citar no prompt" hotkey="c" onPress={() => mencionar($, v.caminho)} />
          {v.temDiff && (
            <Button
              key="modo"
              label={v.modo === 'diff' ? 'Ver conteúdo' : 'Ver diff'}
              hotkey="d"
              onPress={() => verArquivo($, v.caminho, v.modo === 'diff' ? 'conteudo' : 'diff')}
            />
          )}
        </Box>
        {v.aviso && <Text dimColor>{v.aviso}</Text>}
        {v.texto !== '' &&
          (v.modo === 'diff' ? (
            <Code source={v.texto} path={v.caminho} format="diff" />
          ) : (
            <Code source={v.texto} path={v.caminho} startLine={1} />
          ))}
      </Box>
    )
  })

  // 5. Quando um painel fecha pelo X dele, lembra disso também.
  on('ui.close', async ($, e, next) => {
    if (e.id === PAINEL) await update($, estaAberto, () => false)
    if (e.id === VISTA) await update($, visto, () => null)
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, o painel fecha mesmo assim

  // 6. Depois de cada turno o Claude pode ter criado ou mudado arquivos: relê a árvore, o git e o arquivo aberto.
  on('turn.complete', async ($, e, next) => {
    if (await read($, estaAberto)) await atualizar($)
    await releVisto($)
    return next(e)
  })

  // 7. No /clear, lembra se o painel estava aberto; na conversa nova, abre de novo.
  //    Depois de um /clear não vem session.start: vem o SessionStart dos hooks clássicos, com source 'clear'.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') reabrirDepoisDoClear = await read($, estaAberto)
    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear' && reabrirDepoisDoClear) {
      reabrirDepoisDoClear = false
      await abrir($)
    }
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, a conversa nova começa mesmo assim
}
