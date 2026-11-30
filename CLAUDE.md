# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Propósito do repositório

Tutorial em português, em duas partes:

1. **Criar mods para o terminal**: mods que mudam a interface ou o comportamento do Claude Code (status line, painéis, slash commands, hooks).
2. **Distribuir os mods pelo GitHub**: publicar um mod para que outras pessoas o instalem.

O código de exemplo precisa ser mínimo, funcionar e vir com explicação passo a passo. A pessoa usuária quer entender cada pasta, cada arquivo e o papel de cada chamada.

## Estrutura

- `docs/NN-*.md`: um capítulo por arquivo. O índice com o estado de cada capítulo fica no `README.md`.
- `.claude-plugin/marketplace.json`: faz do repositório um marketplace. Cada entrada em `plugins` aponta para `./mods/<nome>`, e o `name` dela precisa ser igual ao do `plugin.json`. Um mod novo precisa entrar aqui.
- `mods/<nome>/`: um mod completo por pasta (`.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/register.ts`). Os trechos de código nos capítulos precisam continuar iguais aos arquivos em `mods/`. Ao mudar um, mude o outro.

## Comandos

```bash
claude plugin validate .               # valida o marketplace e todos os mods de uma vez
claude plugin validate mods/<nome>     # confere o manifesto e o módulo de hooks de um mod
claude plugin test mods/<nome>         # roda os testes em mods/<nome>/tests/*.test.tsx
claude --plugin-dir mods/<nome>        # abre uma sessão com o mod (recarrega ao salvar)
```

## Como trabalhar aqui

- Para escrever ou depurar um mod, use a skill `plugin-authoring`. Ela traz os tipos da API (`claude-code.d.ts`) e os exemplos. Não invente nomes de eventos nem métodos de `$`: confira nos tipos.
- O trabalho alterna entre duas máquinas, sincronizadas pelo GitHub (`main`). Antes de mudar qualquer coisa, rode `git pull`; ao terminar, `git push`. Não confie que a outra máquina tem o mesmo estado de instalação: confira com `claude plugin marketplace list` e `claude plugin list`.
- Instalação recomendada em cada máquina: este repositório como marketplace local (`claude plugin marketplace add .`, nome `mods-tutorial`) e os dois mods instalados dele em escopo user. Assim `claude plugin list` mostra "Read from: .../mods/<nome>" e não existe cópia em cache: depois de um `git pull`, basta `/reload-plugins`. Instalado a partir do GitHub (`Niltonjuniorphd/mods-tutorial`), o mod é uma cópia: só chega com `version` nova + `claude plugin marketplace update mods-tutorial` + `claude plugin update <nome>@mods-tutorial`.
- Para mudar um mod já instalado, edite `mods/<nome>/` direto, rode `claude plugin validate mods/<nome>` e peça para a pessoa usuária digitar `/reload-plugins` (o Claude não consegue rodar esse comando). Não copie um mod instalado para a pasta de dev-mods da sessão: ele carregaria duas vezes (botões e comandos em dobro, dois módulos no mesmo `$.state`).
- Um mod novo pode nascer na pasta de dev-mods da sessão, onde a skill `plugin-authoring` o carrega. Depois de validado, mova-o para `mods/<nome>/`, apague a cópia em dev-mods, adicione a entrada em `.claude-plugin/marketplace.json` e instale uma vez com `/plugin install <nome>@mods-tutorial`. A partir daí vale o fluxo do item anterior.
- Subir `version` no `plugin.json` não é necessário para testar localmente. Faça isso ao publicar uma versão nova no GitHub, e mantenha o `version` mostrado nos capítulos igual ao do `plugin.json`.
- Os dois mods têm testes (`claude plugin test mods/<nome>`). Um defeito corrigido ganha um teste que falha no código antigo.
- APIs usadas até agora:
  - `status-sessao`: `$.session.usage()`, o evento `session.measure`, `turn.complete` (`e.usage`: tokens lidos e gravados no cache), `session.end` com `reason: 'clear'` (o `/clear`), `classic.SessionStart` com `source: 'clear'` (a conversa nova depois do `/clear`; o `$.state` volta ao inicial, então o que atravessa o `/clear` fica numa variável do módulo), `atom`/`read`/`update` com o contrato em `types/index.d.ts` e `ui.render` em `PromptHint` com `tail` (texto no fim da linha de dicas; até a 0.1.0 usava `$.ui.status()`, que desenha uma linha própria acima dela). O início da tarefa é decidido uma vez no `classic.SessionStart` (`inicioDaTarefa`), porque não se sabe se o motor zera o custo no `/clear`.
  - `arvore-arquivos`: `atom`/`read`/`update` com o contrato em `types/index.d.ts`, `ui.render` em `SessionMode` (botão: o único lugar abaixo do prompt que aceita `Button`; `StatusLine` e `BesidePrompt` recusam; com `e.viewport?.isFullscreen === false` não há clique, então vira dica) e `Pane` (painel), `e.presentation?.isFullscreen` no `command.run`, `$.ui.open`/`$.ui.close`, `$.ui.panes` (no `session.start`, acerta `estaAberto` depois de uma recarga), `$.fs.list` (com `try`: pasta ilegível aparece vazia), `$.process.run` (git status para .gitignore e cores, via `rodarGit`: `-c core.fsmonitor=false`, `GIT_OPTIONAL_LOCKS=0`, `timeoutMs: 4000`, `try/catch` porque o `run` rejeita quando o git não inicia ou passa do tempo; caminhos montados com `rev-parse --show-prefix` a partir do cwd), `$.prompt.fill` (citar arquivo com @), `Shaped<T>` + `{ shape }` no átomo que mudou de forma, `$.command.register` + `command.run`, `ui.close` (com `.catch`), `turn.complete` e `session.end` + `classic.SessionStart` (com `.catch`, reabre o painel depois do `/clear`).
- Ao mudar o código de um mod, rode o `claude plugin validate` e confira se as saídas citadas no capítulo continuam iguais.

## Roteiro

1. Anatomia de um mod: pronto.
2. `status-sessao`: cinco indicadores no fim da linha de dicas abaixo do prompt (uso da janela de 5h, uso semanal, uso da janela de contexto, custo da tarefa desde o `/clear` e cache-hit do último turno com os tokens gravados). 0.5.3 (indicadores sobrevivem ao `/clear`; `tail` somado ao de outro mod; custo da tarefa certo mesmo se o motor zerar o total no `/clear`; testes). Pronto.
3. `arvore-arquivos`: botão azul abaixo do prompt, à direita, + `/arvore` que abrem um painel com a árvore de arquivos (0.3.4: pastas que abrem e fecham, .gitignore, cores do git, clique cita o arquivo no prompt, painel reabre depois do `/clear`, git endurecido e caminhos pelo `--show-prefix`, painel abre sem cores se o git falhar, fora da tela cheia troca o botão por dica e ensina o teclado). Pronto.
4. Distribuição via GitHub: `.claude-plugin/marketplace.json` + `/plugin install <mod> --marketplace Niltonjuniorphd/mods-tutorial`. Pronto e publicado em https://github.com/Niltonjuniorphd/mods-tutorial (público).
