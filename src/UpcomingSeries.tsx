import { useContext, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { ChampionCatalog } from '../cli/fearless/champions.ts'
import { ROLES, type Role } from '../cli/fearless/ledger.ts'
import { emptyManualGame, manualWorkspace, type ManualGame, type ManualIssue, type ManualTeamDraft } from '../cli/fearless/manual-series.ts'
import { teamContextFromHistory, type TeamHistorySource } from '../cli/fearless/team-history.ts'
import type { WorkspaceInput } from '../cli/fearless/workspace-core.ts'
import type { TeamContext, TeamOption } from '../cli/fearless/workspace-types.ts'
import { ChampionPicker } from './ChampionPicker'
import { load, type Load } from './workspace-client'
import { reviveCatalog, reviveTeam, type SerializedCatalog, type SerializedTeam } from './workspace-input'
import { roleKey, RolePreferencesContext, type RolePreferences } from './role-preferences'
import './UpcomingSeries.css'

type Setup = {
  teams: [TeamContext, TeamContext]
  bestOf: number
  catalog: ChampionCatalog
  roles: Record<string, Role>
}

type RenderWorkspace = (input: WorkspaceInput) => ReactNode

function unwrap<T>(result: Load<T>): T {
  if (result.data === undefined) throw new Error(result.message)
  return result.data
}

async function prepare(ids: [string, string], bestOf: number, date: string, signal: AbortSignal): Promise<Setup> {
  let teams: Setup['teams']
  let roles: Setup['roles'] = {}
  if (import.meta.env.MODE === 'pages') {
    const [history, demoRoles] = await Promise.all([
      load<TeamHistorySource>('team-history', signal),
      load<Record<string, Role>>('roles', signal),
    ])
    const source = unwrap(history)
    const before = date ? date + 'T00:00:00Z' : undefined
    teams = [teamContextFromHistory(source, ids[0], before), teamContextFromHistory(source, ids[1], before)]
    roles = unwrap(demoRoles)
  } else {
    const [first, second] = await Promise.all(ids.map((teamId) => load<SerializedTeam>('team', signal, { teamId, before: date || undefined })))
    teams = [reviveTeam(unwrap(first)), reviveTeam(unwrap(second))]
  }
  const patch = teams[0].patch ?? teams[1].patch
  const catalog = reviveCatalog(unwrap(await load<SerializedCatalog>('champions', signal, { patch })))
  return { teams, bestOf, catalog, roles }
}

function DraftTeam({ context, draft, side, champions, issues, onChange }: {
  context: TeamContext; draft: ManualTeamDraft; side: string; champions: string[];
  issues: ManualIssue[]; onChange: (draft: ManualTeamDraft) => void;
}) {
  const error = (kind: ManualIssue['kind'], index: number) => issues
    .filter((issue) => issue.teamId === context.team.id && issue.kind === kind && issue.index === index)
    .map((issue) => issue.message).join(' ')

  return <fieldset className="editor-plan manual-team">
    <legend>{context.team.name} · {side}</legend>
    <div className="manual-bans">
      {draft.bans.map((ban, index) => (
        <ChampionPicker key={index} label={'Ban ' + (index + 1)} champions={champions} value={ban} required={false}
          error={error('ban', index)}
          onChange={(champion) => onChange({ ...draft, bans: draft.bans.map((value, i) => i === index ? champion : value) })} />
      ))}
    </div>
    {draft.picks.map((pick, index) => {
      function update(values: Partial<typeof pick>) {
        onChange({ ...draft, picks: draft.picks.map((value, i) => i === index ? { ...value, ...values } : value) })
      }
      return <div className="manual-pick" key={index}>
        <label>Player for pick {index + 1}
          <select aria-label={'Player for pick ' + (index + 1)} value={pick.player} onChange={(event) => update({ player: event.target.value })}>
            <option value="">Choose player</option>
            {context.players.map(({ playerId, player }) => <option key={playerId} value={player}>{player}</option>)}
          </select>
        </label>
        <ChampionPicker label={'Pick ' + (index + 1)} champions={champions} value={pick.champion} required={false}
          error={error('pick', index)} onChange={(champion) => update({ champion })} />
      </div>
    })}
  </fieldset>
}

function DraftEntry({ setup, renderWorkspace }: { setup: Setup; renderWorkspace: RenderWorkspace }) {
  const { teams, catalog, bestOf } = setup
  const teamPair: [TeamContext['team'], TeamContext['team']] = [teams[0].team, teams[1].team]
  const { roles: savedRoles, saveRoles } = useContext(RolePreferencesContext)
  const [games, setGames] = useState<ManualGame[]>([])
  const [roleEdits, setRoleEdits] = useState<RolePreferences>({})
  const [active, setActive] = useState(0)
  const [issues, setIssues] = useState<ManualIssue[]>([])
  const [applied, setApplied] = useState(() => evaluate([], savedRoles).input)
  const [dirty, setDirty] = useState(false)
  const game = games[active]
  const champions = [...new Set(catalog.byKey.values())].sort((a, b) => a.localeCompare(b))

  function evaluate(next: ManualGame[], preferences: RolePreferences) {
    const result = manualWorkspace({ teams: teamPair, bestOf, games: next }, teams, catalog, teamPair[0].id)
    const roles: Record<string, Role> = {}
    for (const context of teams) {
      for (const { playerId, player } of context.players) {
        const role = preferences[roleKey(context.team.id, playerId)] ?? setup.roles[player]
        if (role) roles[player] = role
      }
    }
    result.input.ledgerOptions = { ...result.input.ledgerOptions, roles }
    return result
  }

  function updateGames(next: ManualGame[]) {
    setGames(next)
    setIssues([])
    setDirty(true)
  }

  function updateGame(next: ManualGame) {
    updateGames(games.map((draft, index) => index === active ? next : draft))
  }

  function applyDrafts() {
    const result = evaluate(games, { ...savedRoles, ...roleEdits })
    setIssues(result.issues)
    if (result.issues.length) {
      setActive(result.issues[0].gameNumber - 1)
      return
    }
    setApplied(result.input)
    saveRoles(roleEdits)
    setRoleEdits({})
    setDirty(false)
  }

  return <>
    <section className="panel workspace manual-entry" aria-labelledby="manual-title">
      <header className="panel-head"><div>
        <h2 id="manual-title">{teamPair[0].name} <span className="versus">vs</span> {teamPair[1].name}</h2>
        <p>Best of {bestOf} · Preparing for Game {applied.targetGame}{applied.patch && ' · Patch ' + applied.patch}</p>
      </div></header>
      <details className="manual-roles">
        <summary>Assign player roles</summary>
        <div className="ledger-columns">
          {teams.map((context) => (
            <fieldset className="editor-plan" key={context.team.id}>
              <legend>{context.team.name}</legend>
              {context.players.map(({ player, playerId }) => {
                const key = roleKey(context.team.id, playerId)
                return <label key={playerId}>{player}
                  <select aria-label={'Role for ' + player} value={roleEdits[key] ?? savedRoles[key] ?? setup.roles[player] ?? ''} onChange={(event) => {
                    const role = ROLES.find((option) => option === event.target.value) ?? ''
                    setRoleEdits((previous) => ({ ...previous, [key]: role }))
                    setDirty(true)
                  }}>
                    <option value="">Unassigned</option>
                    {ROLES.map((role) => <option key={role}>{role}</option>)}
                  </select>
                </label>
              })}
            </fieldset>
          ))}
        </div>
      </details>
      <div className="manual-game-controls" role="group" aria-label="Earlier games">
        {games.map((_, index) => (
          <button key={index} className="secondary-button" type="button" aria-pressed={index === active}
            onClick={() => setActive(index)}>Game {index + 1}</button>
        ))}
        {games.length < bestOf - 1 && (
          <button className="secondary-button" type="button" onClick={() => {
            updateGames([...games, emptyManualGame(teamPair, teamPair[0].id)])
            setActive(games.length)
          }}>Add Game {games.length + 1} draft</button>
        )}
      </div>
      {game && <div key={active}>
        <div className="manual-game-head">
          <label>Game {active + 1} first pick
            <select aria-label={'Game ' + (active + 1) + ' first pick'} value={game.blueTeamId} onChange={(event) => updateGame({ ...game, blueTeamId: event.target.value })}>
              {teamPair.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </label>
          {active === games.length - 1 && (
            <button className="secondary-button" type="button" onClick={() => {
              updateGames(games.slice(0, -1))
              setActive(Math.max(0, active - 1))
            }}>Remove Game {active + 1} draft</button>
          )}
        </div>
        <div className="ledger-columns">
          {[...teams].sort((a, b) => Number(b.team.id === game.blueTeamId) - Number(a.team.id === game.blueTeamId)).map((context) => (
            <DraftTeam key={context.team.id} context={context} draft={game.drafts[context.team.id]}
              side={context.team.id === game.blueTeamId ? 'First pick' : 'Second pick'}
              champions={champions} issues={issues.filter((issue) => issue.gameNumber === active + 1)}
              onChange={(draft) => updateGame({ ...game, drafts: { ...game.drafts, [context.team.id]: draft } })} />
          ))}
        </div>
      </div>}
      <div className="editor-actions">
        <p className="field-note">{games.length
          ? 'Enter picks and bans in each team’s draft order. The first-pick team takes bans 1, 3 and 5 and pick 1; under First Selection that can be the red-side team. With a partial draft, only entered picks count toward lockouts.'
          : 'Add an earlier draft when you are ready to prepare for the next game.'}</p>
        <button className="primary-button" type="button" disabled={!dirty} onClick={applyDrafts}>Update preparation</button>
      </div>
      {issues.length > 0 && <div className="state manual-status" role="alert">Check the highlighted draft entries, starting in Game {issues[0].gameNumber}.</div>}
      {dirty && <p className="field-note" role="status">Preparation below uses your last applied draft.</p>}
    </section>
    {renderWorkspace(applied)}
  </>
}

export function UpcomingSeries({ renderWorkspace }: { renderWorkspace: RenderWorkspace }) {
  const [teams, setTeams] = useState<Load<TeamOption[]>>()
  const [teamId, setTeamId] = useState('')
  const [opponentId, setOpponentId] = useState('')
  const [bestOf, setBestOf] = useState(5)
  const [before, setBefore] = useState('')
  const [pending, setPending] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string>()
  const [series, setSeries] = useState<{ id: number; setup: Setup }>()
  const activeRequest = useRef<AbortController>(null)

  useEffect(() => {
    const controller = new AbortController()
    void load<TeamOption[]>('teams', controller.signal).then((value) => {
      if (!controller.signal.aborted) setTeams(value)
    })
    return () => controller.abort()
  }, [attempt])
  useEffect(() => () => activeRequest.current?.abort(), [])

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (activeRequest.current || !teamId || !opponentId || teamId === opponentId) return
    const controller = new AbortController()
    activeRequest.current = controller
    setPending(true)
    setError(undefined)
    void prepare([teamId, opponentId], bestOf, before, controller.signal)
      .then((setup) => {
        if (!controller.signal.aborted) setSeries((previous) => ({ id: (previous?.id ?? 0) + 1, setup }))
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Team history could not load.')
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          activeRequest.current = null
          setPending(false)
        }
      })
  }

  return <>
    <section className="panel workspace manual-setup" aria-labelledby="manual-setup-title">
      <header className="panel-head"><div>
        <h2 id="manual-setup-title">Upcoming series</h2>
        <p>{import.meta.env.MODE === 'pages' ? 'Uses history from the fictional regular season.' : 'Uses the roster from each team’s latest eligible game.'}</p>
      </div></header>
      {teams?.data && teams.data.length >= 2 ? <form onSubmit={start}>
        <fieldset className="manual-settings" disabled={pending}>
          <label>Planning team
            <select required value={teamId} onChange={(event) => setTeamId(event.target.value)}>
              <option value="">Choose team</option>
              {teams.data.filter(({ id }) => id !== opponentId).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label>Opponent
            <select required value={opponentId} onChange={(event) => setOpponentId(event.target.value)}>
              <option value="">Choose team</option>
              {teams.data.filter(({ id }) => id !== teamId).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label>Series format
            <select value={bestOf} onChange={(event) => setBestOf(Number(event.target.value))}>
              <option value={3}>Best of 3</option>
              <option value={5}>Best of 5</option>
            </select>
          </label>
          <label>History before (UTC)
            <input type="date" value={before} onChange={(event) => setBefore(event.target.value)} />
          </label>
        </fieldset>
        <div className="editor-actions">
          <p className="field-note">{series ? 'Starting a new series resets the drafts and plans in this tab.' : 'Leave the date blank to use the latest available history. Drafts stay in this tab.'}</p>
          <button className="primary-button" type="submit" disabled={pending}>{pending ? 'Loading teams…' : series ? 'Start new series' : 'Start series'}</button>
        </div>
      </form> : teams?.message ? <div className="state manual-status" role="alert">
        <p>{teams.message}</p>
        <button type="button" onClick={() => { setTeams(undefined); setAttempt((current) => current + 1) }}>Retry</button>
      </div> : <p className="field-note" role="status">{teams ? 'At least two teams with finished games are needed.' : 'Loading available teams…'}</p>}
      {error && <p className="state manual-status" role="alert">{error}</p>}
    </section>
    {series && <DraftEntry key={series.id} setup={series.setup} renderWorkspace={renderWorkspace} />}
  </>
}
