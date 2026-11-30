import { atom, read, update } from 'claude-code'
import type { EngineInterface, FsEntry, Register } from 'claude-code'

import type { Git, Linha } from '../types'

const PAINEL = 'arvore'
const TITULO = 'Arquivos'
// Sempre escondidas, mesmo fora de um repositório git.
const IGNORAR = new Set(['.git', 'node_modules'])
const COR: Record<Git, string> = { modificado: 'yellow', novo: 'green', 'mudou-dentro': 'yellow' }
// Fora da tela cheia (CLAUDE_CODE_NO_FLICKER=0, tmux), o terminal não entrega cliques ao Claude Code:
// os botões só respondem pelo teclado, e o painel abre acima do prompt em vez de ao lado.
const DICA_TELA_CHEIA = 'Para o painel ao lado e cliques do mouse, inicie o Claude Code com CLAUDE_CODE_NO_FLICKER=1.'

// Valores guardados em $.state: quem desenha lê com read(), quem muda usa update().
const estaAberto = atom({ plugin: 'arvore-arquivos', key: 'estaAberto' } as const, false)
const raiz = atom({ plugin: 'arvore-arquivos', key: 'raiz' } as const, '')
const abertas = atom({ plugin: 'arvore-arquivos', key: 'abertas' } as const, [])
// shape: uma lista guardada pela 0.2.0 (sem `caminho`) é lida como [] e não quebra o desenho.
const linhas = atom({ plugin: 'arvore-arquivos', key: 'linhas' } as const, [], { shape: 'linhas-2' })

type InfoGit = { ignorados: Set<string>; estados: Map<string, Git> }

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

// Pergunta ao git, numa chamada só, o que está ignorado, modificado ou novo.
// O próprio git lê todos os .gitignore. Fora de um repositório, ou se o git falhar, devolve undefined.
async function lerGit($: EngineInterface, pasta: string): Promise<InfoGit | undefined> {
  // Onde a pasta da sessão fica dentro do repositório: '' na raiz, 'mods/' numa subpasta.
  const topo = await rodarGit($, pasta, ['rev-parse', '--show-prefix'])
  if (topo === undefined) return undefined
  const prefixoGit = topo.trim()

  // O "-- ." limita a resposta à pasta da sessão; os caminhos continuam relativos à raiz do repositório.
  const status = await rodarGit($, pasta, ['status', '--porcelain', '-z', '--ignored', '--', '.'])
  if (status === undefined) return undefined

  const ignorados = new Set<string>()
  const estados = new Map<string, Git>()
  // Com -z, cada item é "XY caminho" seguido de \0.
  const itens = status.split('\0')
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i]
    if (!item) continue
    const xy = item.slice(0, 2)
    if (/[RC]/.test(xy)) i++ // renomeado/copiado: o item seguinte é o nome antigo
    const doRepositorio = item.slice(3).replace(/\/$/, '')
    if (!doRepositorio.startsWith(prefixoGit)) continue
    // Monta o caminho a partir da pasta da sessão, a mesma que o $.fs.list percorre.
    const absoluto = `${pasta}/${doRepositorio.slice(prefixoGit.length)}`

    if (xy === '!!') {
      ignorados.add(absoluto)
      continue
    }
    estados.set(absoluto, xy === '??' || xy[0] === 'A' ? 'novo' : 'modificado')

    // Marca as pastas acima, para a mudança aparecer mesmo com elas recolhidas.
    for (let pai = absoluto.slice(0, absoluto.lastIndexOf('/')); pai.length > pasta.length; pai = pai.slice(0, pai.lastIndexOf('/'))) {
      if (!estados.has(pai)) estados.set(pai, 'mudou-dentro')
    }
  }
  return { ignorados, estados }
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
    .filter(item => !IGNORAR.has(item.name) && !ctx.git?.ignorados.has(`${absoluta}/${item.name}`))
    .sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || a.name.localeCompare(b.name))

  const resultado: Linha[] = []
  for (const [i, item] of itens.entries()) {
    const ehUltimo = i === itens.length - 1
    const ehPasta = item.kind === 'dir'
    const caminho = relativa ? `${relativa}/${item.name}` : item.name
    const estaAberta = ehPasta && ctx.abertas.has(caminho)
    // Dentro de uma pasta nova, tudo é novo: o git lista só a pasta.
    const git = herdado ?? ctx.git?.estados.get(`${absoluta}/${item.name}`)

    resultado.push({ prefixo: prefixo + (ehUltimo ? '└── ' : '├── '), nome: item.name, caminho, ehPasta, estaAberta, git })
    if (estaAberta) {
      const filhos = await montarArvore($, ctx, caminho, prefixo + (ehUltimo ? '    ' : '│   '), git === 'novo' ? 'novo' : undefined)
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
  const ctx: Contexto = { raiz: pasta, abertas: new Set(await read($, abertas)), git: await lerGit($, pasta) }
  const novas = await montarArvore($, ctx)
  if (esta !== leitura) return // uma leitura mais nova começou depois desta: ela grava
  await update($, raiz, () => pasta)
  await update($, linhas, () => novas)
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

async function abrir($: EngineInterface) {
  await atualizar($)
  await $.ui.open({ id: PAINEL, title: TITULO })
  await update($, estaAberto, () => true)
}

async function fechar($: EngineInterface) {
  await $.ui.close({ id: PAINEL })
  await update($, estaAberto, () => false)
}

// O $.state é da conversa: o /clear começa outra, o painel fecha e estaAberto volta a false.
// Esta variável do módulo sobrevive ao /clear e lembra se o painel deve voltar.
let reabrirDepoisDoClear = false

export const register: Register = on => {
  // 1. Registra o comando /arvore.
  //    Numa recarga do mod o painel pode ter sumido sem ui.close: o botão confere se ele ainda existe.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'arvore', description: 'Abre ou fecha o painel com a árvore de arquivos' })
    const paineis = await $.ui.panes()
    if (!paineis.some(p => p.id === PAINEL)) await update($, estaAberto, () => false)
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
    return { text: `Painel de arquivos aberto acima do prompt. Use ctrl+x tab para entrar nele, Tab para andar e Enter para abrir uma pasta ou citar um arquivo. ${DICA_TELA_CHEIA}` }
  })

  // 2. O botão: uma etiqueta azul à direita, na linha abaixo do prompt.
  //    Esse lugar (SessionMode) é onde o Claude Code escreve os modos, como "focus".
  //    Fora da tela cheia o clique não chega: no lugar do botão vai uma dica com o comando.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const aberto = await read($, estaAberto)

    if (e.viewport?.isFullscreen === false) {
      return (
        <Box gap={1}>
          {await next(e)}
          <Text dimColor>
            {aberto ? 'arquivos: ctrl+x tab' : 'arquivos: /arvore'}
          </Text>
        </Box>
      )
    }

    return (
      <Box gap={1}>
        {await next(e)}
        <Button key="alternar" plain onPress={() => (aberto ? fechar($) : abrir($))}>
          <Text color="white" backgroundColor="blue">
            {aberto ? ' ✕ arquivos ' : ' ≡ arquivos '}
          </Text>
        </Button>
      </Box>
    )
  })

  // 3. O painel: cada pasta é um botão que abre ou fecha; cada arquivo, um botão que o cita no prompt.
  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const pasta = await read($, raiz)
    const lista = await read($, linhas)
    const nomeDaRaiz = pasta.split('/').pop() || pasta

    return (
      <Box flexDirection="column">
        <Text bold>{nomeDaRaiz}/</Text>
        {lista.length === 0 && <Text dimColor>(pasta vazia)</Text>}
        {lista.map(l => (
          <Box>
            <Text dimColor>{l.prefixo}</Text>
            {l.ehPasta ? (
              <Button key={`pasta:${l.caminho}`} plain onPress={() => alternarPasta($, l.caminho)}>
                <Text bold color={l.git === 'novo' ? 'green' : 'blue'}>
                  {l.estaAberta ? '▾ ' : '▸ '}{l.nome}/
                </Text>
                {l.git === 'mudou-dentro' && <Text color="yellow"> •</Text>}
              </Button>
            ) : (
              <Button key={`arquivo:${l.caminho}`} plain onPress={() => mencionar($, l.caminho)}>
                <Text color={l.git ? COR[l.git] : undefined}>{l.nome}</Text>
              </Button>
            )}
          </Box>
        ))}
        <Box marginTop={1} flexDirection="column">
          <Text dimColor>pasta: abre/fecha · arquivo: cita no prompt</Text>
          {e.viewport?.isFullscreen === false && (
            <Text dimColor>sem mouse: ctrl+x tab entra · Tab anda · Enter escolhe · Esc sai</Text>
          )}
          <Text dimColor>
            <Text color="yellow">modificado</Text> · <Text color="green">novo</Text>
          </Text>
        </Box>
        <Box marginTop={1}>
          <Button key="atualizar" label="Atualizar" hotkey="r" onPress={() => atualizar($)} />
        </Box>
      </Box>
    )
  })

  // 4. Quando o painel fecha pelo X dele, lembra disso também.
  on('ui.close', async ($, e, next) => {
    if (e.id === PAINEL) await update($, estaAberto, () => false)
    return next(e)
  }).catch(($, e, next) => next(e)) // se o hook falhar, o painel fecha mesmo assim

  // 5. Depois de cada turno o Claude pode ter criado ou mudado arquivos: relê a árvore e o git.
  on('turn.complete', async ($, e, next) => {
    if (await read($, estaAberto)) await atualizar($)
    return next(e)
  })

  // 6. No /clear, lembra se o painel estava aberto; na conversa nova, abre de novo.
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
