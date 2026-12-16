import type { CenterRequest, CenterReply, Side, Edit, Relay } from './center-model.ts'
import type { BoardRequest, BoardResult } from './board-model.ts'
import type { Command, Answer } from './state.ts'
declare module 'orca' {
  interface PluginRequests {
    management: { input: Command; output: Answer }
    center: { input: CenterRequest; output: CenterReply }
    centerRelay: { input: Relay; output: boolean }
    boardCommand: { input: Command; output: Omit<Answer, 'state'> & { revision: number } }
    board: { input: BoardRequest; output: BoardResult }
    sprintkit: { input: Command; output: Answer }
  }
  interface PluginPanelEvents {
    centerDisplay: Side | null
    centerEdit: Edit
    selection: { project: string; iteration: string; seq: number }
    changed: { revision: number }
  }
}
