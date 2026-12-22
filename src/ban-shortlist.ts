import type { Ledger } from '../cli/fearless/ledger.ts'
import type { LockSource } from '../cli/fearless/rules.ts'
import type { PlanComparison } from '../cli/fearless/workspace-types.ts'

export const MAX_BANS = 5

export interface BranchNote {
  trigger: string
  response: string
}

export function summarizeShortlist(ledger: Ledger, champions: string[], locks: Map<string, LockSource>, nameOf: (champion: string) => string,
  comparison?: PlanComparison, edited = false) {
  const bans = champions.map((champion) => ({ champion, lockedBy: locks.get(nameOf(champion)) }))
  const active = new Set(bans.filter((ban) => !ban.lockedBy).map((ban) => nameOf(ban.champion)))
  const teams = ledger.pools.map((pool) => {
    const affected = pool.players.reduce((sum, player) => sum + player.comfort.filter((pick) =>
      !pick.lockedBy && active.has(nameOf(pick.champion))).length, 0)
    return { team: pool.team, affected, open: pool.remaining }
  })
  const plans = comparison?.plans.map(({ before, originalAvailable }) => ({
    plan: before.plan,
    available: edited ? before.available : originalAvailable,
    banned: before.plan.slots.filter((slot) => active.has(nameOf(slot.champion))).map((slot) => slot.champion),
  })) ?? []
  return { bans, activeCount: active.size, teams, plans }
}

export type BanShortlist = ReturnType<typeof summarizeShortlist>
