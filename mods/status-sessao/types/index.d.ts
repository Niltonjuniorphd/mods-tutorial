// Contrato dos valores que o mod guarda em $.state.
// O histórico de tarefas fica em $.store (dura entre sessões), na chave 'tarefas', como Tarefa[].

// Uma tarefa encerrada: do /clear (ou do início da sessão) até o /clear seguinte (ou o fim da sessão).
export type Tarefa = {
  inicio: number        // ms desde 1970, quando a tarefa começou
  fim: number           // ms desde 1970, quando terminou
  pasta: string         // a pasta da sessão: separa as tarefas por repositório
  custo: number         // US$ (estimativa)
  turnos: number        // turnos da conversa principal (os dos subagentes não contam)
  cacheHit: number | null // % da entrada de todos os turnos lida do cache
  picoContexto: number  // maior uso da janela de contexto, em %
  compactacoes: number
  agentes: number       // subagentes iniciados
}

// Um indicador da linha: o nome (azul), o valor (na cor do nível) e uma nota opcional (apagada).
// O nível é o semáforo: 'ok' verde, 'atencao' amarelo, 'ruim' vermelho; null deixa o valor sem cor.
export type Nivel = 'ok' | 'atencao' | 'ruim' | null
export type Indicador = { nome: string; valor: string; nivel: Nivel; nota?: string }

// Uma linha da composição do contexto: "Messages 31.2k", "MCP tools 12.4k"...
export type Parte = { nome: string; tokens: number }

declare module 'claude-code' {
  interface PluginState {
    'status-sessao': {
      medidas: Indicador[] // sessão, semana e contexto; [] antes dos números
      custo: number | null // custo total da sessão em US$ (estimativa), ou null antes do primeiro número
      custoInicio: number // o custo total no último /clear: onde a tarefa atual começou
      cache: number | null // % da entrada do último turno lida do cache (99.6), ou null antes do primeiro turno
      gravado: number | null // tokens que o último turno gravou no cache, ou null antes do primeiro turno
      mediaTarefas: number | null // custo médio das tarefas do histórico (US$), ou null sem histórico

      // A tarefa atual, somada turno a turno (o /clear zera tudo).
      inicioEm: number // ms desde 1970; 0 antes do primeiro número
      turnos: number
      entrada: number // tokens de entrada de todos os turnos
      lidoDoCache: number // desses, os lidos do cache
      picoContexto: number // em %
      compactacoes: number
      agentes: number
      avisoContexto: number // o último limite de contexto avisado (60, 80), ou 0

      // A terceira linha.
      modelo: string | null // o modelo da conversa principal, ou null antes da primeira leitura
      esforco: string | null // o esforço do último pedido ('high'...), ou null antes dele ou em modelo sem esforço

      // O painel do /relatorio.
      relatorioAberto: boolean
      composicao: Parte[] // o que ocupa a janela de contexto agora, do maior para o menor
    }
  }
}
