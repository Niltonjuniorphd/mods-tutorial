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
- `mods/<nome>/`: um mod completo por pasta (`.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/register.ts` ou `register.tsx`, `types/index.d.ts` quando usa `$.state`, `tests/*.test.tsx`). Os trechos de código nos capítulos precisam continuar iguais aos arquivos em `mods/`. Ao mudar um, mude o outro.
- Versão atual de cada mod: o `version` do `plugin.json`. Histórico de mudanças: `git log`.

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
- Instalação recomendada em cada máquina: este repositório como marketplace local (`claude plugin marketplace add .`, nome `mods-tutorial`) e os mods instalados dele em escopo user. Assim `claude plugin list` mostra "Read from: .../mods/<nome>" e não existe cópia em cache: depois de um `git pull`, basta `/reload-plugins`. Instalado a partir do GitHub (`Niltonjuniorphd/mods-tutorial`), o mod é uma cópia: só chega com `version` nova + `claude plugin marketplace update mods-tutorial` + `claude plugin update <nome>@mods-tutorial`.
- Para mudar um mod já instalado, edite `mods/<nome>/` direto, rode `claude plugin validate mods/<nome>` e peça para a pessoa usuária digitar `/reload-plugins` (o Claude não consegue rodar esse comando). Não copie um mod instalado para a pasta de dev-mods da sessão: ele carregaria duas vezes (botões e comandos em dobro, dois módulos no mesmo `$.state`).
- Um mod novo pode nascer na pasta de dev-mods da sessão, onde a skill `plugin-authoring` o carrega. Depois de validado, mova-o para `mods/<nome>/`, apague a cópia em dev-mods, adicione a entrada em `.claude-plugin/marketplace.json` e instale uma vez com `/plugin install <nome>@mods-tutorial`. A partir daí vale o fluxo do item anterior.
- Subir `version` no `plugin.json` não é necessário para testar localmente. Faça isso ao publicar uma versão nova no GitHub, e mantenha o `version` mostrado nos capítulos igual ao do `plugin.json`.
- Cada mod tem testes (`claude plugin test mods/<nome>`). Um defeito corrigido ganha um teste que falha no código antigo.
- Ao mudar o código de um mod, rode o `claude plugin validate` e confira se as saídas citadas no capítulo continuam iguais.
- Ao mudar um mod, atualize a memória do projeto (`mod-<nome>.md`): versão, o que mudou e as APIs que ele usa. Este arquivo não guarda versões nem a lista de APIs por mod.

## Roteiro

1. Anatomia de um mod.
2. `status-sessao`: indicadores de uso no fim da linha de dicas abaixo do prompt.
3. `arvore-arquivos`: botão abaixo do prompt + `/arvore` que abrem um painel com a árvore de arquivos.
4. Distribuição via GitHub: `.claude-plugin/marketplace.json` + `/plugin install <mod> --marketplace Niltonjuniorphd/mods-tutorial`. Publicado em https://github.com/Niltonjuniorphd/mods-tutorial (público).

O estado de cada capítulo fica no `README.md`.
