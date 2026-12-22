import { MANUAL_SERIES_ID } from '../cli/fearless/manual-series.ts'
import { compareFromInput, readComparison, type WorkspaceInput } from '../cli/fearless/workspace-core.ts'
import type { CompareRequest, PlanComparison } from '../cli/fearless/workspace-types.ts'

export function compareManual(input: WorkspaceInput, body: CompareRequest): PlanComparison {
  const request = readComparison(body, 1)
  if (request.seriesId !== MANUAL_SERIES_ID || input.planTeam.id !== request.teamId || input.targetGame !== request.targetGame || !input.blind) {
    throw new Error('The typed-in series changed. Compare again.')
  }
  const result = compareFromInput(request, input)
  if ('ledger' in result) return result
  throw new Error('The typed-in series could not be evaluated.')
}
