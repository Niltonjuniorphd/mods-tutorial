// Contrato dos valores que o mod guarda em $.state.

// O que o git diz de um item: modificado, novo (ainda fora do git), ignorado
// ou, numa pasta, que há mudança em algum arquivo dentro dela.
export type Git = 'modificado' | 'novo' | 'mudou-dentro' | 'ignorado'

export type Linha = {
  prefixo: string      // os traços da árvore: "│   ├── "
  nome: string         // só o nome: "register.tsx"
  caminho: string      // relativo à raiz: "hooks/register.tsx"
  ehPasta: boolean
  estaAberta: boolean  // só conta nas pastas
  git?: Git
}

// Um item modificado ou novo, para o filtro "só alterados".
export type Alterado = {
  caminho: string      // relativo à raiz; uma pasta nova termina em "/"
  git: 'modificado' | 'novo'
}

// A linha do topo do painel: a branch e quanto ela está à frente e atrás do remoto.
export type Branch = {
  nome: string
  aFrente: number
  atras: number
}

// O arquivo aberto no painel de pré-visualização.
export type Visto = {
  caminho: string           // relativo à raiz
  modo: 'conteudo' | 'diff'
  texto: string             // o conteúdo ou o diff; vazio quando não há o que mostrar
  temDiff: boolean          // o arquivo está modificado: o botão "Ver diff" aparece
  aviso?: string            // arquivo binário, cortado ou ilegível
}

declare module 'claude-code' {
  interface PluginState {
    'arvore-arquivos': {
      estaAberto: boolean
      raiz: string
      abertas: string[]       // caminhos das pastas expandidas
      linhas: Shaped<Linha[]> // Shaped: a forma de Linha mudou desde a 0.2.0
      alterados: Alterado[]
      branch: Branch | null   // null fora de um repositório git
      soAlterados: boolean
      visto: Visto | null     // null com a pré-visualização fechada
    }
  }
}
