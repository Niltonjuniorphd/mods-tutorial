# 3. Painel lateral com a árvore de arquivos

Neste capítulo você vai construir o mod [`arvore-arquivos`](../mods/arvore-arquivos). Ele tem duas partes:

- um **botão** azul à direita, na linha abaixo do prompt: `≡ arquivos` abre o painel e vira `✕ arquivos` enquanto ele está aberto;
- um **painel** à direita do terminal com a árvore de diretórios da pasta onde a sessão roda:

```
mods-tutorial/
├── ▾ docs/
│   ├── 01-anatomia-de-um-mod.md
│   └── ...
├── ▸ mods/ •
├── CLAUDE.md
└── README.md

pasta: abre/fecha · arquivo: cita no prompt
modificado · novo

[Atualizar]
```

No painel:

- **clicar numa pasta** abre (`▾`) ou fecha (`▸`) a pasta. Todas começam fechadas;
- **clicar num arquivo** escreve `@caminho/do/arquivo` no prompt, para você pedir algo ao Claude sobre ele;
- o que o **`.gitignore`** ignora não aparece;
- as **cores do git** marcam os arquivos: amarelo para modificado e verde para novo. Uma pasta com mudanças dentro ganha um `•` amarelo, mesmo fechada.

O comando `/arvore` também abre e fecha o painel.

> O painel fica ao lado da conversa quando o terminal tem pelo menos 110 colunas (no modo tela cheia). Em um terminal mais estreito, ele aparece acima do prompt.

> **Fora da tela cheia não há clique.** Com `CLAUDE_CODE_NO_FLICKER=0` (ou dentro do tmux, por padrão), o Claude Code desenha no layout normal do terminal: o terminal não lhe entrega os cliques do mouse, e o painel abre acima do prompt. O mod percebe isso e troca o botão pela dica `arquivos: /arvore`. O painel passa a ser usado pelo teclado: `ctrl+x tab` entra nele, `Tab` anda entre as pastas e os arquivos, `Enter` escolhe e `Esc` volta ao prompt. Para ter o painel ao lado e os cliques, inicie o Claude Code com `CLAUDE_CODE_NO_FLICKER=1` (por exemplo, com `export CLAUDE_CODE_NO_FLICKER=1` no `~/.bashrc`). No WSL, esse era o motivo de o botão "não funcionar".

## O que há de novo em relação ao capítulo 2

| Novidade | Para quê |
|----------|----------|
| `register.tsx` (com **x**) | o arquivo usa JSX (`<Box>`, `<Text>`) para desenhar |
| `tests/*.test.tsx` | testes que apertam botões sem abrir o Claude Code |
| `types/index.d.ts` | declara os valores que o mod guarda em `$.state` |
| `atom`, `read`, `update` | guardar valores e redesenhar a tela quando eles mudam |
| `ui.render` | desenhar o botão (`SessionMode`) e o painel (`Pane`) |
| `$.ui.open` / `$.ui.close` | abrir e fechar o painel |
| `$.ui.panes` | saber se o painel ainda existe depois de uma recarga do mod |
| `$.fs.list` | listar o conteúdo de uma pasta |
| `$.process.run` | rodar o `git` para saber o que está ignorado ou mudou |
| `$.prompt.fill` | escrever no prompt |
| `$.command.register` | criar o comando `/arvore` |

## Passo 1: as pastas

```
mods/arvore-arquivos/
├── .claude-plugin/
│   └── plugin.json
├── hooks/
│   ├── hooks.json
│   └── register.tsx
├── tests/
│   ├── botao.test.tsx
│   └── painel.test.tsx
├── types/
│   └── index.d.ts
└── tsconfig.json
```

O `tsconfig.json` (uma linha, `"extends": "./.claude-plugin/types/tsconfig.json"`) é criado pelo Claude Code na primeira vez que carrega o mod. Ele serve para o editor e o `tsc` entenderem os tipos.

## Passo 2: o manifesto

```json
{
  "name": "arvore-arquivos",
  "version": "0.3.4",
  "author": { "name": "Nilton" },
  "license": "MIT",
  "description": "Um botão azul abaixo do prompt abre um painel à direita com a árvore de arquivos do projeto: pastas que abrem e fecham, cores do git e arquivos que se citam no prompt.",
  "types": "./types/index.d.ts"
}
```

O campo novo é `types`: ele aponta para o contrato de estado (passo 4). O `license` diz sob qual licença o mod é distribuído (o texto completo está no [`LICENSE`](../LICENSE) da raiz).

## Passo 3: o ponto de entrada

```json
{ "modules": ["./register.tsx"] }
```

## Passo 4: o contrato de estado

`types/index.d.ts`:

```ts
// O que o git diz de um item: modificado, novo (ainda fora do git)
// ou, numa pasta, que há mudança em algum arquivo dentro dela.
export type Git = 'modificado' | 'novo' | 'mudou-dentro'

export type Linha = {
  prefixo: string      // os traços da árvore: "│   ├── "
  nome: string         // só o nome: "register.tsx"
  caminho: string      // relativo à raiz: "hooks/register.tsx"
  ehPasta: boolean
  estaAberta: boolean  // só conta nas pastas
  git?: Git
}

declare module 'claude-code' {
  interface PluginState {
    'arvore-arquivos': {
      estaAberto: boolean
      raiz: string
      abertas: string[]       // caminhos das pastas expandidas
      linhas: Shaped<Linha[]> // Shaped: a forma de Linha mudou desde a 0.2.0
    }
  }
}
```

O mod guarda quatro valores: se o painel está aberto, qual é a pasta raiz, quais pastas estão expandidas e as linhas da árvore. O `claude plugin validate` confere que o código só lê e escreve as chaves declaradas aqui.

### Por que guardar em `$.state`, e não numa variável?

1. **Redesenho automático.** Um hook de desenho que leu um valor com `read()` roda de novo sozinho quando outro código muda esse valor com `update()`. É assim que o botão troca de texto e o painel mostra a árvore nova.
2. **Sobrevive à recarga.** Quando você salva o arquivo, o mod recarrega e as variáveis comuns voltam ao valor inicial. O que está em `$.state` continua. Por isso as pastas que você abriu continuam abertas depois de salvar.

### Por que `Shaped<...>`?

O valor guardado sobrevive à recarga, e isso tem um efeito colateral: o código novo encontra o valor que o código antigo guardou. Na versão 0.2.0, uma `Linha` não tinha `caminho`. Se a sessão estava com o painel aberto na 0.2.0 e o mod recarrega como 0.3.0, o painel receberia linhas sem `caminho`, e os botões de arquivo citariam `@undefined`.

`Shaped<Linha[]>` no contrato, junto com `{ shape: 'linhas-2' }` no átomo (passo 5a), põe uma etiqueta no valor gravado. Um valor gravado com outra etiqueta, ou sem etiqueta, é lido como o valor inicial (`[]`). Quando mudar a forma de `Linha` de novo, troque a etiqueta para `'linhas-3'`.

## Passo 5: o código

O arquivo completo está em [`hooks/register.tsx`](../mods/arvore-arquivos/hooks/register.tsx). Vamos por partes.

### 5a. Os átomos

```ts
const estaAberto = atom({ plugin: 'arvore-arquivos', key: 'estaAberto' } as const, false)
const raiz = atom({ plugin: 'arvore-arquivos', key: 'raiz' } as const, '')
const abertas = atom({ plugin: 'arvore-arquivos', key: 'abertas' } as const, [])
// shape: uma lista guardada pela 0.2.0 (sem `caminho`) é lida como [] e não quebra o desenho.
const linhas = atom({ plugin: 'arvore-arquivos', key: 'linhas' } as const, [], { shape: 'linhas-2' })
```

Um átomo é o endereço de um valor (`plugin` + `key`, as mesmas chaves do contrato) com o valor inicial dele.

### 5b. Perguntar ao git

Para respeitar o `.gitignore`, o mod não lê o arquivo. Ler o `.gitignore` direito daria trabalho: há um em cada pasta, as regras têm `*`, `**` e `!`, e ainda existe o `.git/info/exclude` e o ignore global. Em vez disso, o mod pergunta ao próprio git, que já faz tudo isso. Com uma única chamada, ele descobre o que está ignorado, o que foi modificado e o que é novo:

```ts
async function rodarGit($, pasta, args) {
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

async function lerGit($, pasta) {
  // Onde a pasta da sessão fica dentro do repositório: '' na raiz, 'mods/' numa subpasta.
  const topo = await rodarGit($, pasta, ['rev-parse', '--show-prefix'])
  if (topo === undefined) return undefined   // não é um repositório git, ou o git falhou
  const prefixoGit = topo.trim()

  const status = await rodarGit($, pasta, ['status', '--porcelain', '-z', '--ignored', '--', '.'])
  // ...
}
```

- **`$.process.run(argv, { cwd, env, timeoutMs })`** roda um programa e espera ele terminar. A resposta traz `exitCode`, `stdout` e `stderr`. O programa e os argumentos vão numa lista (`argv`), sem shell no meio. Por isso um nome de pasta com espaço não quebra nada.
- **`rodarGit`** devolve só o `stdout`, ou `undefined` quando o git não dá uma resposta útil. O `try` existe porque o `$.process.run` não devolve um `exitCode` em dois casos: o programa não inicia (git fora do PATH) e o programa passa do `timeoutMs`. Nesses casos ele *rejeita*. Sem o `try`, o erro subia até o `abrir()`, o `$.ui.open` nunca rodava e o botão não fazia nada. Isso acontece fácil num repositório em `/mnt/c` no WSL, onde o `git status` é lento. Com o `try`, o painel abre sem as cores do git.
- **`rodarGit`** também junta três cuidados, porque o mod roda o git sozinho, ao fim de cada turno, sem a pessoa pedir:
  - `-c core.fsmonitor=false`: o `.git/config` de um repositório pode apontar `core.fsmonitor` para um programa, e o `git status` rodaria esse programa. Num repositório baixado de um lugar estranho (um `.zip`, por exemplo), isso é um jeito de executar código na sua máquina. Desligar a opção custa nada.
  - `GIT_OPTIONAL_LOCKS=0`: sem ela, o `git status` às vezes regrava o `.git/index` e trava o `index.lock`. Um `git commit` seu (ou do Claude) no mesmo instante falharia com `index.lock: File exists`. Com ela, o status só lê.
  - `timeoutMs: 4000`: o padrão do `$.process.run` é 30 s. Sem um limite menor, um git lento num repositório enorme deixaria o painel meio minuto sem abrir. Com 4 s, o pior caso são 8 s (dois comandos) e o painel abre sem as cores.
- **`git rev-parse --show-prefix`** diz onde a pasta da sessão fica dentro do repositório: vazio na raiz, `mods/` se você abriu o Claude Code em `mods/`. Os caminhos do `git status` são relativos à raiz do repositório, e o prefixo é o que falta para ligá-los à pasta da sessão. Se o comando falhar (`exitCode` diferente de 0), a pasta não é um repositório. Nesse caso o mod devolve `undefined` e o painel mostra tudo, menos `.git` e `node_modules`.
- **`git status --porcelain -z --ignored -- .`** devolve uma linha por item, no formato `XY caminho`, separadas por `\0`:

  | `XY` | Significa | No painel |
  |------|-----------|-----------|
  | `!!` | ignorado pelo `.gitignore` | some |
  | `??` | novo, ainda fora do git | verde |
  | `A ` | novo, já no `git add` | verde |
  | ` M`, `M `, `MM`... | modificado | amarelo |

  O `-z` (separar por `\0` em vez de quebra de linha) faz o git escrever os caminhos sem aspas nem escapes, mesmo os que têm espaço ou acento.

A segunda metade da função percorre essas linhas:

```ts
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
```

- Pastas inteiras ignoradas ou novas vêm com `/` no fim (`dist/`), que o `.replace(/\/$/, '')` tira.
- Um arquivo renomeado ocupa dois itens: o nome novo e, logo depois, o antigo. O `i++` pula o antigo. O `R` pode estar em qualquer uma das duas colunas do `XY`, por isso o teste olha as duas.
- O caminho absoluto é montado a partir de `pasta` (o `$.session.cwd()`), não da raiz que o git diz. Se a pasta da sessão é um link simbólico, o git devolveria o caminho real, diferente do que o `$.fs.list` percorre, e nenhuma cor bateria.
- O laço de dentro sobe de pasta em pasta até a raiz e marca cada uma como `mudou-dentro`. É ele que põe o `•` em `mods/` quando você mexe em `mods/arvore-arquivos/hooks/register.tsx`.

### 5c. Montar a árvore

```ts
async function montarArvore($, ctx, relativa = '', prefixo = '', herdado?) {
  const absoluta = relativa ? `${ctx.raiz}/${relativa}` : ctx.raiz
  let lidos
  try {
    lidos = await $.fs.list(absoluta)
  } catch {
    return [] // pasta sem permissão de leitura, ou apagada no meio da leitura: aparece vazia
  }
  const itens = lidos
    .filter(item => !IGNORAR.has(item.name) && !ctx.git?.ignorados.has(`${absoluta}/${item.name}`))
    .sort(/* pastas primeiro, depois ordem alfabética */)

  for (const [i, item] of itens.entries()) {
    const ehUltimo = i === itens.length - 1
    const ehPasta = item.kind === 'dir'
    const caminho = relativa ? `${relativa}/${item.name}` : item.name
    const estaAberta = ehPasta && ctx.abertas.has(caminho)
    // Dentro de uma pasta nova, tudo é novo: o git lista só a pasta.
    const git = herdado ?? ctx.git?.estados.get(`${absoluta}/${item.name}`)
    // uma linha com ├── (ou └── se ehUltimo); se a pasta está aberta, chama a si mesma
  }
}
```

- `$.fs.list(pasta)` devolve `{ name, kind, ... }` para cada item. `kind` vale `'file'`, `'dir'` ou `'other'`. Um link simbólico é `'other'`, mesmo que aponte para uma pasta: o mod não entra nele, então um link que aponta para cima (`a -> ..`) não vira uma árvore sem fim.
- Se `$.fs.list` falha (uma pasta sem permissão de leitura), o `try` faz essa pasta aparecer vazia. Sem ele, o erro derrubaria a árvore inteira, e o hook do `turn.complete` falharia a cada turno.
- A função é **recursiva**: para cada pasta **aberta**, ela chama a si mesma com um prefixo maior (`│   ` ou `    `). Isso desenha as linhas verticais da árvore. Uma pasta fechada não é lida do disco, então um projeto grande não pesa.
- O `ctx` (contexto) junta o que vale para a árvore inteira: a raiz, as pastas abertas (um `Set`, para consultar rápido) e a resposta do git.
- `herdado` passa `'novo'` para tudo o que está dentro de uma pasta nova. O git lista a pasta (`?? src/nova/`), mas não os arquivos dela.
- `IGNORAR` continua pulando `.git` e `node_modules`, inclusive fora de um repositório git.

O módulo não tem acesso ao `fs` nem ao `child_process` do Node.js. Arquivos são lidos pelo `$.fs`, e programas rodam pelo `$.process`.

### 5d. Abrir, fechar, atualizar e as ações do painel

```ts
let leitura = 0

async function atualizar($) {
  const esta = ++leitura
  const pasta = await $.session.cwd()
  const ctx = { raiz: pasta, abertas: new Set(await read($, abertas)), git: await lerGit($, pasta) }
  const novas = await montarArvore($, ctx)
  if (esta !== leitura) return // uma leitura mais nova começou depois desta: ela grava
  await update($, raiz, () => pasta)
  await update($, linhas, () => novas)
}

async function alternarPasta($, caminho) {
  await update($, abertas, lista => (lista.includes(caminho) ? lista.filter(c => c !== caminho) : [...lista, caminho]))
  await atualizar($)
}

async function mencionar($, caminho) {
  const mencao = caminho.includes(' ') ? `@"${caminho}"` : `@${caminho}`
  await $.prompt.fill({ text: `${mencao} `, mode: 'insert' })
}

async function abrir($) {
  await atualizar($)
  await $.ui.open({ id: PAINEL, title: TITULO })
  await update($, estaAberto, () => true)
}

async function fechar($) {
  await $.ui.close({ id: PAINEL })
  await update($, estaAberto, () => false)
}
```

- **`leitura`** conta as chamadas de `atualizar`. Duas podem se cruzar: você clica numa pasta enquanto o fim do turno relê a árvore. Sem o contador, a que terminasse por último gravaria, mesmo sendo a mais velha, e o clique pareceria perdido. Com ele, só a mais nova grava.
- `$.ui.open` só *pede* o painel. Quem desenha o conteúdo é o hook do passo 5f. Os dois se encontram pelo `id`.
- **`alternarPasta`** tira o caminho da lista `abertas` se ele estava lá, ou põe se não estava, e monta a árvore de novo. Fechar uma pasta não tira as subpastas da lista. Por isso, quando você a reabre, as subpastas que estavam abertas voltam abertas.
- **`mencionar`** usa `$.prompt.fill` para escrever no prompt. `mode: 'insert'` põe o texto onde está o cursor e mantém o que você já digitou. Os outros modos são `'replace'` (troca tudo) e `'append'` (põe no fim). O `@caminho` é a mesma menção que você digitaria à mão: ao enviar, o Claude lê o arquivo. Um caminho com espaço vai entre aspas.

### 5e. O botão

```tsx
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
```

**Onde o botão aparece.** Abaixo do prompt há três lugares onde um mod pode desenhar, mas só um deles aceita botão:

| Lugar (`component`) | Onde fica | Aceita `Button`? |
|---------------------|-----------|------------------|
| `StatusLine` | linha de status, abaixo do prompt | não: só `Box`, `Text` e `Link` |
| `BesidePrompt` | à direita do prompt | não: só `Box`, `Text` e `Client` |
| `SessionMode` | à direita, na linha de baixo, onde aparecem os modos (`focus`, ...) | **sim** |

Se você tentar pôr um `Button` num lugar que não aceita, o Claude Code pula o hook e escreve o motivo na conversa, por exemplo: `Button in a StatusLine, which draws only Box, Text and Link: take it out`.

**Detalhes do código:**

- **`{await next(e)}`** desenha o que o Claude Code já mostraria ali (os modos). Sem isso, o mod esconderia os modos e os desenhos de outros mods nesse lugar.
- **`plain`** tira os colchetes do botão (`[ label ]`), e o `<Text>` de dentro define a aparência: branco sobre fundo azul.
- **`key="alternar"`** é o endereço do botão. O teste do passo 6 usa esse endereço para apertá-lo.
- Os elementos (`Box`, `Button`, `Text`) **não são globais**. Eles vêm de `$.ui.resolve(e)`, porque cada superfície (terminal, desktop, ...) tem os seus.
- Clique na etiqueta para abrir ou fechar o painel.
- **`e.viewport?.isFullscreen`** diz em qual layout o terminal está. Com `false` (o layout normal, sem cliques), um botão não reagiria a nada, então o hook desenha no lugar uma dica em cinza: `arquivos: /arvore` com o painel fechado, `arquivos: ctrl+x tab` com ele aberto. O `?.` e a comparação com `false` mantêm o botão quando o Claude Code não informa o layout.

### 5f. O painel

```tsx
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
```

- `requestId: PAINEL` faz o hook desenhar só o painel com esse `id`.
- Cada linha é um `<Box>` (lado a lado, por padrão) com os traços da árvore em cinza (`dimColor`) e um **botão** com o nome.
- **Cada botão precisa de um `key` só dele.** É o endereço que o terminal usa para achar o botão depois de redesenhar. O caminho já é único, e os prefixos `pasta:` e `arquivo:` evitam que um arquivo e o botão `atualizar` tenham o mesmo endereço.
- Um `Button` aceita como filhos só texto e `<Text>`. Por isso o `•` é um segundo `<Text>`, e não um `<Box>`.
- `COR` traduz o estado do git numa cor: `{ modificado: 'yellow', novo: 'green', 'mudou-dentro': 'yellow' }`.
- O botão `Atualizar` tem `hotkey="r"`: com o painel em foco, a tecla `r` aperta o botão.
- Fora da tela cheia (`e.viewport?.isFullscreen === false`), o rodapé do painel ganha a linha `sem mouse: ctrl+x tab entra · Tab anda · Enter escolhe · Esc sai`. Com o painel em foco, `Enter` aperta o botão onde está o foco, como um clique.

### 5g. Manter tudo em dia

```ts
on('ui.close', async ($, e, next) => {
  if (e.id === PAINEL) await update($, estaAberto, () => false)
  return next(e)
}).catch(($, e, next) => next(e))

on('turn.complete', async ($, e, next) => {
  if (await read($, estaAberto)) await atualizar($)
  return next(e)
})
```

- **`ui.close`** roda sempre que o painel fecha, inclusive pelo X do próprio painel, que não passa pelo `fechar()`. Assim o botão sabe que deve voltar a `≡ arquivos`.
- O **`.catch`** é uma rede de segurança. Se o hook der erro, `next(e)` deixa o painel fechar mesmo assim. O `validate` avisa (`gating hook without .catch`) quando um hook que pode bloquear uma ação não tem essa rede.
- **`turn.complete`** roda no fim de cada resposta do Claude. Ele pode ter criado, apagado ou mudado arquivos, então o mod relê a árvore e pergunta ao git de novo. As cores se atualizam sozinhas.

### 5g'. Sobreviver ao `/clear`

```ts
// O $.state é da conversa: o /clear começa outra, o painel fecha e estaAberto volta a false.
// Esta variável do módulo sobrevive ao /clear e lembra se o painel deve voltar.
let reabrirDepoisDoClear = false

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
}).catch(($, e, next) => next(e))
```

O `/clear` começa uma conversa nova no mesmo processo. O painel fecha e os átomos em `$.state` voltam ao valor inicial, então o `estaAberto` da conversa nova é `false`. A variável `reabrirDepoisDoClear` fica fora do `register`, no módulo, que continua carregado depois do `/clear`.

- **`session.end`** com `e.reason === 'clear'` roda antes da troca, quando `estaAberto` ainda tem o valor antigo. O hook anota se o painel estava aberto.
- **`classic.SessionStart`** com `e.source === 'clear'` roda no começo da conversa nova (o `session.start` não roda de novo). Se o painel estava aberto, `abrir()` relê a árvore, abre o painel e marca `estaAberto`. As pastas abertas antes do `/clear` voltam fechadas, porque `abertas` também foi zerado. O `.catch` tem o mesmo papel do que está no `ui.close`: se o hook falhar, a conversa nova começa mesmo assim.

### 5h. O comando `/arvore`

```ts
on('session.start', async ($, e, next) => {
  await $.command.register({ name: 'arvore', description: 'Abre ou fecha o painel com a árvore de arquivos' })
  const paineis = await $.ui.panes()
  if (!paineis.some(p => p.id === PAINEL)) await update($, estaAberto, () => false)
  return next(e)
})

on('command.run', { command: 'arvore' }, async ($, e) => {
  if (await read($, estaAberto)) { await fechar($); return { text: 'Painel de arquivos fechado.' } }
  await abrir($)
  if (e.presentation?.isFullscreen !== false) return { text: 'Painel de arquivos aberto.' }
  return { text: `Painel de arquivos aberto acima do prompt. Use ctrl+x tab para entrar nele, ... ${DICA_TELA_CHEIA}` }
})
```

O comando é registrado no `session.start` e respondido pelo hook `command.run`. O `text` devolvido aparece na conversa.

`e.presentation` diz onde a resposta do comando vai aparecer: `isFullscreen` é o mesmo fato que o `e.viewport.isFullscreen` dos desenhos. Fora da tela cheia, a resposta ensina a usar o painel pelo teclado e termina com `DICA_TELA_CHEIA`: *Para o painel ao lado e cliques do mouse, inicie o Claude Code com CLAUDE_CODE_NO_FLICKER=1.*

O `session.start` também roda a cada recarga do mod. Uma recarga pode tirar o painel da tela sem passar pelo hook `ui.close`, e o `$.state` sobrevive a ela: `estaAberto` ficaria `true` com o painel fechado, o botão mostraria `✕` e o fim de cada turno releria o disco à toa. `$.ui.panes()` lista os painéis do mod que existem agora; se o `arvore` não está entre eles, o hook acerta `estaAberto`.

## Passo 6: conferir e rodar

```bash
claude plugin validate mods/arvore-arquivos
claude --plugin-dir mods/arvore-arquivos --plugin-dir mods/status-sessao
```

O `--plugin-dir` pode ser repetido para carregar os dois mods juntos.

O `validate` deve listar, entre outras linhas:

```
./register.tsx hooks: session.start, command.run{command=arvore}, ui.render{component=SessionMode}, ui.render{component=Pane, requestId=arvore} ..., ui.close, turn.complete, session.end, classic.SessionStart
./register.tsx calls: $.command.register, $.fs.list (via montarArvore), $.process.run (via rodarGit), $.prompt.fill (via mencionar), ...
./register.tsx state writes: arvore-arquivos.abertas, arvore-arquivos.estaAberto, arvore-arquivos.linhas, arvore-arquivos.raiz
```

A linha `calls` mostra o que o mod faz fora dele. É por ela que alguém que vai instalar o mod vê, sem ler o código, que ele roda programas (`$.process.run`) e escreve no prompt (`$.prompt.fill`).

Logo abaixo aparecem duas linhas que o `status-sessao` não tinha: `Hosts not read for: modules (1)` e `Hosts not declared`. Como o mod roda um programa, o `validate` avisa que não consegue saber, lendo o código, a quais endereços da rede esse programa chega, e lembra que eles podem ser declarados em `network.hosts` no `plugin.json`. O `git status` e o `git rev-parse` só leem a pasta local, então não há nada a declarar. O aviso `ICON_MISSING` é o mesmo do capítulo 2, e o resultado continua `✔ Validation passed`.

### Testar o botão sem abrir o Claude Code

`tests/botao.test.tsx` monta o botão, aperta e confere o texto:

```tsx
import { expect, test } from 'claude-code/testing'

const BOTAO = {
  plugin: 'arvore-arquivos',
  surface: 'terminal',
  component: 'SessionMode',
  props: { modes: ['focus'] },
} as const

test('o botão abre e fecha o painel', async ($, on) => {
  // No teste não há disco: respondemos as chamadas que o mod faz com dados de mentira.
  on('session.cwd', () => ({ value: '/projeto' }))
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('fs.list', () => ({ value: [{ name: 'README.md', kind: 'file', size: 10, mtimeMs: 0, isLink: false }] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))

  const ui = await $.ui.mount(BOTAO)
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ≡ arquivos ')

  await ui.press({ key: 'alternar' })
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ✕ arquivos ')

  await ui.press({ key: 'alternar' })
  expect((await ui.find({ key: 'alternar' }))?.text).toBe(' ≡ arquivos ')
  await ui.unmount()
})
```

- `$.ui.mount(...)` desenha um lugar da tela (aqui o `SessionMode`) só com o seu mod.
- `ui.press({ key })` aperta o botão pelo `key` dele, e `ui.find({ key })` devolve o que está desenhado.
- O teste não tem disco nem tela de verdade. Por isso, cada chamada que o mod faz ao `$` (`session.cwd`, `process.run`, `fs.list`, `ui.open`, `ui.close`) precisa de uma resposta falsa com `on(...)` devolvendo `{ value }`. Sem ela, o teste falha com `no implementation for ui.open`.
- Aqui o `process.run` responde `exitCode: 128`, que é o que o git devolve fora de um repositório. Assim o teste do botão não depende do git.

> Foi esse teste que mostrou por que `fechar()` também faz `update($, estaAberto, () => false)`. Quando o `$.ui.close` é respondido por outra coisa (aqui, o teste), o evento `ui.close` não chega ao mod, e o botão ficaria preso em `✕`. Gravar o estado no próprio `fechar()` não depende disso.

### Testar o painel com um projeto de mentira

`tests/painel.test.tsx` monta um projeto falso: um disco (`DISCO`, uma lista de itens por pasta) e a saída que o `git status` daria (`GIT_STATUS`):

```tsx
const DISCO: Record<string, FsEntry[]> = {
  '/projeto': [pasta('src'), pasta('dist'), arquivo('README.md'), arquivo('.env')],
  '/projeto/src': [arquivo('app.ts'), arquivo('novo.ts')],
}
const GIT_STATUS = [' M src/app.ts', '?? src/novo.ts', '!! dist/', '!! .env', ''].join('\0')
```

A resposta falsa do `process.run` olha o `argv` para saber qual comando o mod rodou:

```tsx
const saidaDoGit = (stdout: string) => ({
  value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

// rev-parse --show-prefix: a sessão está na raiz do repositório, então o prefixo é vazio.
on('process.run', (_, e) => saidaDoGit(e.argv.includes('rev-parse') ? '\n' : GIT_STATUS))
```

Os testes então montam o painel (`component: 'Pane', requestId: 'arvore'`) e apertam os botões pelo `key`:

```tsx
await ui.press({ key: 'pasta:src' })
expect((await ui.find({ key: 'pasta:src' }))?.text).toBe('▾ src/ •')
expect(await ui.find({ key: 'arquivo:src/app.ts' })).toBeDefined()
```

Para o `prompt.fill`, a resposta falsa guarda o que o mod escreveu, e o teste confere:

```tsx
const escrito: string[] = []
on('prompt.fill', (_, e) => {
  escrito.push(e.text)
  return { isFilled: true, text: e.text, cursor: e.text.length }
})
// ...
await ui.press({ key: 'arquivo:src/app.ts' })
expect(escrito).toEqual(['@src/app.ts '])
```

Rode os testes com:

```bash
claude plugin test mods/arvore-arquivos
```

```
tests/botao.test.tsx:
(pass) o botão abre e fecha o painel
(pass) os modos do Claude Code continuam aparecendo
(pass) fora da tela cheia, no lugar do botão aparece a dica do /arvore

tests/painel.test.tsx:
(pass) esconde o que o .gitignore ignora e marca a pasta com mudanças
(pass) clicar numa pasta abre e fecha
(pass) clicar num arquivo escreve @caminho no prompt
(pass) fora de um repositório git, mostra tudo menos .git e node_modules
(pass) o git roda sem fsmonitor, sem gravar o índice e com tempo limite
(pass) numa subpasta do repositório, as cores continuam certas
(pass) uma pasta que não se pode ler aparece vazia, sem quebrar a árvore
(pass) se o git não inicia ou passa do tempo, o painel abre sem as cores
(pass) fora da tela cheia, o painel ensina a navegar pelo teclado
```

Para simular o layout, `$.ui.mount` aceita `viewport: { columns, rows, isFullscreen }`, o mesmo `e.viewport` que o hook lê.

Um evento aceita um `on(...)` só por teste (o segundo falha com `registered twice`). Por isso os testes que mudam uma resposta (git, disco ou pasta da sessão) não usam `projeto(on)`: cada um registra as próprias respostas falsas, com a que ele quer mudar.

## Para experimentar

- Troque o fundo `blue` por `magenta`, ou tire o `backgroundColor` e deixe só `color="blue"` para um botão mais discreto.
- Coloque `'docs'` em `IGNORAR` para esconder a pasta do tutorial.
- Troque `mode: 'insert'` por `'replace'` em `mencionar` e veja o prompt ser trocado inteiro.
- Deixe as pastas da raiz abertas desde o início: no átomo `abertas`, troque `[]` por `['docs', 'mods']`.
- Mostre o tamanho de cada arquivo: `$.fs.list` já traz `size` em bytes.
- Pinte os arquivos apagados: o git os marca com `D`, mas eles não estão mais no disco. Como fazer o painel mostrá-los riscados (`strikethrough`)?

Próximo: [4. Distribuir um mod pelo GitHub](04-distribuir-no-github.md).
