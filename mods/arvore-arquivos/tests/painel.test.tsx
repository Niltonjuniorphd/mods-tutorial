import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { FsEntry } from 'claude-code'

const BOTAO = { plugin: 'arvore-arquivos', surface: 'terminal', component: 'SessionMode', props: { modes: [] } } as const
const PAINEL = {
  plugin: 'arvore-arquivos',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'arvore',
  props: { title: 'Arquivos', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

const arquivo = (name: string) => ({ name, kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false })
const pasta = (name: string) => ({ name, kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false })

// Um projeto de mentira em /projeto: o disco e o git que o mod enxerga no teste.
const DISCO: Record<string, FsEntry[]> = {
  '/projeto': [pasta('src'), pasta('dist'), arquivo('README.md'), arquivo('.env')],
  '/projeto/src': [arquivo('app.ts'), arquivo('novo.ts')],
  '/projeto/dist': [arquivo('saida.pdf')],
}
const GIT_STATUS = [' M src/app.ts', '?? src/novo.ts', '!! dist/', '!! .env', ''].join('\0')

const saidaDoGit = (stdout: string) => ({
  value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

function projeto(on: Parameters<TestBody>[1]) {
  on('session.cwd', () => ({ value: '/projeto' }))
  on('fs.list', (_, e) => ({ value: DISCO[e.path] ?? [] }))
  // rev-parse --show-prefix: a sessão está na raiz do repositório, então o prefixo é vazio.
  on('process.run', (_, e) => saidaDoGit(e.argv.includes('rev-parse') ? '\n' : GIT_STATUS))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  mock.clock(on) // a releitura periódica: o relógio só anda quando o teste manda
}

test('mostra esmaecido o que o .gitignore ignora e marca a pasta com mudanças', async ($, on) => {
  projeto(on)
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })

  const ui = await $.ui.mount(PAINEL)
  expect(await ui.find({ key: 'pasta:src' })).toBeDefined()
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▸ src/ •')
  expect(await ui.find({ key: 'arquivo:README.md' })).toBeDefined()
  // Ignorados aparecem, esmaecidos; os demais não.
  expect((await ui.find({ type: 'Text', text: '.env' }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: '▸ dist/' }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: 'README.md' }))?.props.dimColor).toBeFalsy()
  // Tudo o que está dentro de uma pasta ignorada também aparece esmaecido.
  await ui.press({ key: 'pasta:dist' })
  expect((await ui.find({ type: 'Text', text: 'saida.pdf' }))?.props.dimColor).toBe(true)
  // Recolhida, a pasta não mostra os arquivos de dentro.
  expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeUndefined()

  await ui.unmount()
  await botao.unmount()
})

test('clicar numa pasta abre e fecha', async ($, on) => {
  projeto(on)
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  await ui.press({ key: 'pasta:src' })
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▾ src/ •')
  expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeDefined()
  expect(await ui.find({ key: 'arquivo:src/novo.ts' })).toBeDefined()

  await ui.press({ key: 'pasta:src' })
  expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeUndefined()

  await ui.unmount()
  await botao.unmount()
})

test('fora de um repositório git, mostra tudo menos .git e node_modules', async ($, on) => {
  on('session.cwd', () => ({ value: '/solto' }))
  on('fs.list', () => ({ value: [pasta('.git'), pasta('node_modules'), arquivo('.env')] }))
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: 'not a git repository', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  expect(await ui.find({ key: 'arquivo:.env' })).toBeDefined()
  expect(await ui.find({ key: 'pasta:.git' })).toBeUndefined()
  expect(await ui.find({ key: 'pasta:node_modules' })).toBeUndefined()

  await ui.unmount()
  await botao.unmount()
})

test('o git roda sem fsmonitor, sem gravar o índice e com tempo limite', async ($, on) => {
  on('session.cwd', () => ({ value: '/projeto' }))
  on('fs.list', (_, e) => ({ value: DISCO[e.path] ?? [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const chamadas: { argv: readonly string[]; env?: Record<string, string>; timeoutMs?: number }[] = []
  on('process.run', (_, e) => {
    chamadas.push({ argv: e.argv, env: e.init?.env, timeoutMs: e.init?.timeoutMs })
    return saidaDoGit(e.argv.includes('rev-parse') ? '\n' : GIT_STATUS)
  })
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })

  expect(chamadas.length).toBe(2)
  for (const c of chamadas) {
    expect(c.argv.slice(0, 3)).toEqual(['git', '-c', 'core.fsmonitor=false'])
    expect(c.env).toEqual({ GIT_OPTIONAL_LOCKS: '0' })
    expect(c.timeoutMs).toBe(4000)
  }
  await botao.unmount()
})

test('numa subpasta do repositório, as cores continuam certas', async ($, on) => {
  // A sessão está em /repo/app; o git responde com caminhos a partir de /repo.
  on('session.cwd', () => ({ value: '/repo/app' }))
  on('fs.list', (_, e) => ({ value: e.path === '/repo/app' ? [pasta('src'), arquivo('main.ts')] : [] }))
  on('process.run', (_, e) => {
    return saidaDoGit(e.argv.includes('rev-parse') ? 'app/\n' : [' M app/main.ts', '?? app/src/', ''].join('\0'))
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  expect((await ui.find({ key: 'arquivo:main.ts' }))?.text).toBe('main.ts')
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▸ src/')
  // main.ts em amarelo (modificado) e src/ em verde (nova): os caminhos do git batem com os da sessão.
  expect(JSON.stringify((await ui.find({ key: 'arquivo:main.ts' }))?.children)).toContain('"yellow"')
  expect(JSON.stringify((await ui.find({ key: 'pasta:src' }))?.children)).toContain('"green"')

  await ui.unmount()
  await botao.unmount()
})

test('uma pasta que não se pode ler aparece vazia, sem quebrar a árvore', async ($, on) => {
  on('session.cwd', () => ({ value: '/projeto' }))
  on('process.run', (_, e) => saidaDoGit(e.argv.includes('rev-parse') ? '\n' : GIT_STATUS))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.list', (_, e) => {
    if (e.path === '/projeto/src') throw new Error('EACCES: permission denied')
    return { value: DISCO[e.path] ?? [] }
  })
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  const ui = await $.ui.mount(PAINEL)

  await ui.press({ key: 'pasta:src' })
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▾ src/ •')
  expect(await ui.find({ key: 'arquivo:README.md' })).toBeDefined()

  await ui.unmount()
  await botao.unmount()
})

test('se o git não inicia ou passa do tempo, o painel abre sem as cores', async ($, on) => {
  on('session.cwd', () => ({ value: '/projeto' }))
  on('fs.list', (_, e) => ({ value: DISCO[e.path] ?? [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  // O $.process.run rejeita: git fora do PATH, ou um status que passa dos 4 s.
  on('process.run', () => {
    throw new Error('timed out after 4000 ms')
  })
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })
  expect((await botao.find({ key: 'alternar' }))?.text).toBe(' ✕ arquivos ')

  const ui = await $.ui.mount(PAINEL)
  // Sem o git, nada fica escondido nem colorido: dist/ e .env aparecem, src/ sem o "•".
  expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▸ src/')
  expect(await ui.find({ key: 'pasta:dist' })).toBeDefined()
  expect(await ui.find({ key: 'arquivo:.env' })).toBeDefined()

  await ui.unmount()
  await botao.unmount()
})

test('fora da tela cheia, o painel ensina a navegar pelo teclado', async ($, on) => {
  projeto(on)
  const botao = await $.ui.mount(BOTAO)
  await botao.press({ key: 'alternar' })

  const semMouse = /sem mouse: ctrl\+x tab entra/
  const inline = await $.ui.mount({ ...PAINEL, viewport: { columns: 120, rows: 40, isFullscreen: false } })
  expect(await inline.find({ type: 'Text', text: semMouse })).toBeDefined()
  await inline.unmount()

  const dock = await $.ui.mount({ ...PAINEL, viewport: { columns: 160, rows: 40, isFullscreen: true } })
  expect(await dock.find({ type: 'Text', text: semMouse })).toBeUndefined()
  await dock.unmount()
  await botao.unmount()
})
