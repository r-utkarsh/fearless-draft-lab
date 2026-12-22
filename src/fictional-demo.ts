import { compareFromInput, readComparison, readSelection, setupFromInput } from '../cli/fearless/workspace-core.ts'
import { reviveInput, type SerializedInput } from './workspace-input'
import type { ArchivedSeries } from '../cli/fearless/types.ts'
import { scoutLeague, type ScoutQuery } from '../cli/fearless/scouting.ts'

async function read(file: string, signal: AbortSignal) {
  const response = await fetch(import.meta.env.BASE_URL + 'sample/' + file + '.json', {
    signal,
    cache: 'no-cache',
    headers: { Accept: 'application/json' },
  })
  if (response.status === 404 || (response.ok && !response.headers.get('content-type')?.includes('application/json'))) {
    throw new Error('This tab is using an older version of the demo. Refresh the page to load the current series.')
  }
  if (!response.ok) throw new Error('The fictional demo data could not load.')
  return response.json()
}

/** The public demo has no server: every request is answered from pre-built fictional JSON files. */
export async function loadFictional(path: string, body: unknown, signal: AbortSignal) {
  if (path === 'scouting') {
    const sessions: ArchivedSeries[] = await read('draft-study', signal)
    return scoutLeague(sessions, body as ScoutQuery)
  }
  if (['series', 'teams', 'example', 'roles', 'champions', 'team-history'].includes(path)) return read(path, signal)
  const { seriesId, session, teamId: team, targetGame } = readSelection(body)
  const mode = path === 'recorded' ? 'recorded' : 'blind'
  const data: SerializedInput = await read([seriesId, session, team, targetGame, mode].join('_'), signal)
  if (path === 'workspace') return data
  const input = reviveInput(data)
  return path === 'setup' ? setupFromInput(input) : compareFromInput(readComparison(body), input)
}
