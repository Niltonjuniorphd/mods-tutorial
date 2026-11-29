// Contrato dos valores que o mod guarda em $.state.

declare module 'claude-code' {
  interface PluginState {
    'status-sessao': {
      texto: string // "sessão 23% | semana 9% | contexto 41.2k/200k (21%)", ou '' antes dos números
      custo: number | null // custo total da sessão em US$ (estimativa), ou null antes do primeiro número
      custoInicio: number // o custo total no último /clear: onde a tarefa atual começou
      cache: number | null // % da entrada do último turno lida do cache (99.6), ou null antes do primeiro turno
      gravado: number | null // tokens que o último turno gravou no cache, ou null antes do primeiro turno
    }
  }
}
