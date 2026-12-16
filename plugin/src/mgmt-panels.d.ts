import type { Atom, Host, Child } from './mgmt-runtime.ts'
import type { Wizard } from './wizard.ts'
import type { Command, Snapshot } from './state.ts'
import type { RecordMap } from './domain.ts'

/** The hand-written adapter exposes only the panel surfaces the workbench needs. */
export function createPanels(host: Host): {
  ui: {
    tab: Atom<string>
    ticket: Atom<string>
    ticketOnly: Atom<boolean>
    snapshot: Atom<Snapshot>
    draft: Atom<RecordMap>
    edited(): boolean
    leaving: Atom<{ next: () => unknown } | null>
    results: Atom<Record<string, unknown>>
    preview: Atom<{ text: string; command: Command } | null>
    loading: Atom<boolean>
    error: Atom<string>
    entry: Atom<string>
    fail(error: unknown): void
    jump(name: string, open?: string): void
    request(op: string): Promise<void>
  }
  wizardUi: { wizard: Atom<Wizard | null>; startWizard(): Promise<void> }
  panel: { Panel(): Child; setup(ctx: { subscriptions: { dispose(): void }[] }): void }
}
