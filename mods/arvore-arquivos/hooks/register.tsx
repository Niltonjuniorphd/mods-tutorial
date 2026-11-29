import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Linha } from '../types'

const PAINEL = 'arvore'
const TITULO = 'Arquivos'
const IGNORAR = new Set(['.git', 'node_modules'])
const PROFUNDIDADE = 4

// Valores guardados em $.state: quem desenha lê com read(), quem muda usa update().
const estaAberto = atom({ plugin: 'arvore-arquivos', key: 'estaAberto' } as const, false)
const raiz = atom({ plugin: 'arvore-arquivos', key: 'raiz' } as const, '')
const linhas = atom({ plugin: 'arvore-arquivos', key: 'linhas' } as const, [])

// Percorre as pastas e devolve uma linha por arquivo, já com os traços da árvore.
async function montarArvore($: EngineInterface, pasta: string, prefixo = '', nivel = 0): Promise<Linha[]> {
  if (nivel >= PROFUNDIDADE) return []
  const itens = (await $.fs.list(pasta))
    .filter(item => !IGNORAR.has(item.name))
    .sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || a.name.localeCompare(b.name))

  const resultado: Linha[] = []
  for (const [i, item] of itens.entries()) {
    const ehUltimo = i === itens.length - 1
    const ehPasta = item.kind === 'dir'
    resultado.push({ prefixo: prefixo + (ehUltimo ? '└── ' : '├── '), nome: item.name, ehPasta })
    if (ehPasta) {
      const filhos = await montarArvore($, `${pasta}/${item.name}`, prefixo + (ehUltimo ? '    ' : '│   '), nivel + 1)
      resultado.push(...filhos)
    }
  }
  return resultado
}

// Lê o disco de novo e guarda o resultado; o painel se redesenha sozinho.
async function atualizar($: EngineInterface) {
  const pasta = await $.session.cwd()
  const novas = await montarArvore($, pasta)
  await update($, raiz, () => pasta)
  await update($, linhas, () => novas)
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

export const register: Register = on => {
  // 1. Registra o comando /arvore.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'arvore', description: 'Abre ou fecha o painel com a árvore de arquivos' })
    return next(e)
  })

  on('command.run', { command: 'arvore' }, async $ => {
    if (await read($, estaAberto)) {
      await fechar($)
      return { text: 'Painel de arquivos fechado.' }
    }
    await abrir($)
    return { text: 'Painel de arquivos aberto.' }
  })

  // 2. O botão: uma etiqueta azul à direita, na linha abaixo do prompt.
  //    Esse lugar (SessionMode) é onde o Claude Code escreve os modos, como "focus".
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const aberto = await read($, estaAberto)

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

  // 3. O painel: desenha as linhas guardadas.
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
          <Text>
            <Text dimColor>{l.prefixo}</Text>
            <Text bold={l.ehPasta} color={l.ehPasta ? 'blue' : undefined}>
              {l.nome}{l.ehPasta ? '/' : ''}
            </Text>
          </Text>
        ))}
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

  // 5. Depois de cada turno o Claude pode ter criado arquivos: relê a árvore.
  on('turn.complete', async ($, e, next) => {
    if (await read($, estaAberto)) await atualizar($)
    return next(e)
  })
}
