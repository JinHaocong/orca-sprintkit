import type { BoardRequest, BoardResult } from './board-model.ts'
import type { Command, Answer } from './state.ts'
declare module 'orca' {
  interface PluginRequests {
    boardCommand: { input: Command; output: Omit<Answer, 'state'> & { revision: number } }
    board: { input: BoardRequest; output: BoardResult }
    sprintkit: { input: Command; output: Answer }
  }
  interface PluginPanelEvents {
    selection: { project: string; iteration: string; seq: number }
    changed: { revision: number }
  }
}
