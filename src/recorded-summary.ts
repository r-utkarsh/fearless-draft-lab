import type { PlanComparison, RecordedComparison } from '../cli/fearless/workspace-types.ts'
import type { ResponseFinding } from '../cli/fearless/plans.ts'

export function findingText({ slot, action, outcome, unrecordedBan }: ResponseFinding) {
  const at = action ? ' · Slot ' + action.slot : ''
  switch (outcome) {
    case 'secured': return slot.champion + ' picked by ' + action?.player + at
    case 'denied-by-opponent-ban':
    case 'denied-by-plan-team-ban': return slot.champion + ' banned by ' + action?.teamName + at
    case 'denied-by-opponent-pick': return slot.champion + ' picked by ' + (action?.player ?? action?.teamName) + ' (' + action?.teamName + ')' + at
    case 'picked-by-plan-team-other-player': return slot.champion + ' assigned to ' + action?.player + ' instead of ' + slot.player + at
    case 'picked-by-plan-team-player-unknown': return slot.champion + ' picked by ' + action?.teamName + ' · Player unknown' + at
    case 'untouched': return slot.champion + ' untouched'
    case 'undetermined': return unrecordedBan
      ? slot.champion + ' undetermined because a ban slot is unverified'
      : slot.champion + ' undetermined in the legal prefix'
  }
}

export function recordedSummary(data: RecordedComparison, blind: PlanComparison) {
  const survivors = data.repairs.filter(({ verdict }) => verdict === 'not-denied')
  const denied = data.repairs.filter(({ verdict }) => verdict === 'denied')
  const denial = [...denied, ...data.plans.filter(({ verdict }) => verdict === 'denied')]
    .flatMap(({ findings }) => findings).find(({ outcome }) => outcome.startsWith('denied-'))
  const replacement = (id: string) => blind.repairs.find(({ before }) => before.plan.id === id)?.evidence.champion
  const names = survivors.map(({ plan }) => replacement(plan.id))
  const deniedName = denied.length === 1 ? replacement(denied[0].plan.id) : undefined
  let title: string
  if (names.length > 0 && names.length <= 2 && names.every(Boolean) && deniedName) {
    const subject = names.join(' and ')
    title = `${subject} ${names.length === 1 ? 'repair survives' : 'repairs survive'}. ${deniedName} does not.`
  } else if (data.repairs.length) {
    const open = survivors.length
    title = open
      ? `${open} of ${data.repairs.length} ${data.repairs.length === 1 ? 'repair survives' : 'repairs survive'} the replay.`
      : 'No repair is confirmed to survive the replay.'
  } else {
    const open = data.plans.filter(({ verdict }) => verdict === 'not-denied').length
    title = open ? `${open} of ${data.plans.length} plans survive the replay.` : 'No plan is confirmed to survive the replay.'
  }
  const blocked = data.plans.filter(({ verdict }) => verdict === 'blocked-before-draft')
  const blocker = blocked.length === 1 ? `Plan ${blocked[0].plan.id} was blocked before the draft began.` : ''
  const detail = [
    data.firstConflictSlot ? `The replay hit a conflict at slot ${data.firstConflictSlot}. Later actions are reference only.` : '',
    [...data.plans, ...data.repairs].some(({ findings }) => findings.some(({ unrecordedBan }) => unrecordedBan))
      ? 'An unverified ban slot leaves some outcomes undetermined.' : '',
    denial ? findingText(denial) + '.' : '',
    blocker,
  ].filter(Boolean).join(' ')
  return { title, detail: detail || `The recorded picks and bans were checked against the ${blind.edit ? 'edited' : 'original'} lockouts.` }
}
