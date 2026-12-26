import { useContext, useId, useMemo, useState } from 'react'
import { HIGH_SHARE, ROLES, type Ledger, type PickValue, type Role, type TeamPools } from '../cli/fearless/ledger.ts'
import { applyEdit, championKey } from '../cli/fearless/rules.ts'
import { ledgerFromInput, type WorkspaceInput } from '../cli/fearless/workspace-core.ts'
import type { PlanComparison } from '../cli/fearless/workspace-types.ts'
import { BanPlanner } from './BanPlanner'
import { MAX_BANS, summarizeShortlist, type BranchNote } from './ban-shortlist'
import { PrepSheet } from './PrepSheet'
import { ScoutingView, type StudyContext } from './ScoutingView'
import { roleKey, RolePreferencesContext, type RolePreferences } from './role-preferences'
import './SeriesLedger.css'

type Section = 'pools' | 'bans' | 'picks' | 'board' | 'shift' | 'evidence'
type PoolRole = '' | Role | 'unassigned'

const pickLabels: Record<PickValue['kind'], string> = {
  deny: 'High opponent use',
  save: 'High planning-team use',
  contested: 'High use on both teams',
  neutral: 'Lower prior use',
}

const shareFormat = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

function PickUsage({ share, player }: { share: number; player?: PickValue['owner'] }) {
  return <><strong>{shareFormat.format(share)}</strong>
    {player && <small>{player.player}{player.role && ' · ' + player.role} · {player.count}/{player.games} prior games</small>}
  </>
}

function PickPanel({ ledger, knownFormat }: { ledger: Ledger; knownFormat: boolean }) {
  // Without a known format the ledger assumes best of 5, the longest series, so `later` is an upper bound.
  const later = ledger.gamesAfterTarget
  return <section aria-label="Pick cost and denial">
    <p className="ledger-note ledger-method">{later > 0
      ? <>Picking a champion in Game {ledger.targetGame} removes it for both teams in {knownFormat ? 'up to ' + later + ' later ' + (later === 1 ? 'game' : 'games') : 'any later games'}. Each score adds the shares of prior games in which players on that team used the champion. The player with the highest share is shown. High use means a combined share of at least {shareFormat.format(HIGH_SHARE)}.</>
      : <>Game {ledger.targetGame} is the last possible game of {knownFormat ? 'this best of ' + ledger.bestOf : 'a series'}. No pick carries a lockout into another game.</>}</p>
    {later > 0 && (ledger.pickValues.length ? <div className="pick-value-wrap" tabIndex={0} role="region" aria-label="Open champion pick values">
      <table className="pick-value-table">
        <thead><tr><th scope="col">Champion</th><th scope="col">Pick cost</th><th scope="col">Denial value</th></tr></thead>
        <tbody>{ledger.pickValues.map((pick) => (
          <tr key={pick.champion}>
            <th scope="row">{pick.champion}<small>{pickLabels[pick.kind]}</small></th>
            <td><PickUsage share={pick.cost} player={pick.owner} /></td>
            <td><PickUsage share={pick.denial} player={pick.rival} /></td>
          </tr>
        ))}</tbody>
      </table>
    </div> : <p className="ledger-note">No open comfort picks meet the history threshold.</p>)}
  </section>
}

function PoolTeam({ pool, label, minGames, role, onRole }: {
  pool: TeamPools; label: string; minGames: number; role: PoolRole; onRole?: (playerId: string, role: Role | '') => void;
}) {
  const players = role ? pool.players.filter((player) => (player.role ?? 'unassigned') === role) : pool.players
  const [initialPlayer] = useState(() => players[0]?.playerId)
  const remaining = players.reduce((sum, player) => sum + player.remaining, 0)
  const comfort = players.reduce((sum, player) => sum + player.comfort.length, 0)
  return <section className="ledger-team" aria-label={label + ' remaining pools'}>
    <header className="ledger-team-heading">
      <div><p className="eyebrow">{label}</p><h3>{pool.team.name}</h3></div>
      <span>{remaining}/{comfort} open</span>
    </header>
    {pool.players.length === 0 && <p className="ledger-note">No player history is available for this team.</p>}
    {pool.players.length > 0 && players.length === 0 && <p className="ledger-note">No players match this role.</p>}
    {players.map((player) => (
      <details className="ledger-player" key={player.playerId} open={player.playerId === initialPlayer}>
        <summary>
          <span><strong>{player.player}</strong>{player.role && <small>{player.role}</small>}</span>
          <span>{player.remaining}/{player.comfort.length} open</span>
        </summary>
        <p className="ledger-note">{player.games} prior games{player.games < 3 ? ' · Insufficient history' : player.thin ? ' · Small sample' : ''}</p>
        {onRole && <label className="pool-role">Role for {player.player}
          <select aria-label={'Role for ' + player.player} value={player.role ?? ''} onChange={(event) => {
            const role = ROLES.find((item) => item === event.target.value)
            onRole(player.playerId, role ?? '')
          }}>
            <option value="">Unassigned</option>
            {ROLES.map((role) => <option key={role}>{role}</option>)}
          </select>
        </label>}
        {player.comfort.length === 0 ? <p className="ledger-note">No champions with at least {minGames} prior games.</p>
          : <ul className="pool-entries">
            {player.comfort.map((entry) => (
              <li key={entry.champion} className={entry.lockedBy ? 'pool-locked' : undefined}>
                <div><strong>{entry.champion}</strong><span className="ledger-count">{entry.count}/{player.games}</span></div>
                <small>
                  {entry.lockedBy && <span className="pool-lock">Locked · G{entry.lockedBy.gameNumber} slot {entry.lockedBy.slot} · {entry.lockedBy.teamName}</span>}
                  {entry.lastPlayedAt && <span>Last played {entry.lastPlayedAt.slice(0, 10)}{entry.lastPatch ? ' · Patch ' + entry.lastPatch : ''}</span>}
                </small>
              </li>
            ))}
          </ul>}
      </details>
    ))}
  </section>
}

function BanPanel({ ledger, canAdd, addBan }: {
  ledger: Ledger; canAdd: (champion: string) => boolean; addBan: (champion: string) => void;
}) {
  const id = useId()
  const opponent = ledger.pools[1]
  const opposingBans = ledger.banPressure.filter(({ teamId }) => teamId === opponent.team.id)
  const repeated = opposingBans.filter(({ repeated }) => repeated)
  const shown = repeated.length ? repeated : opposingBans.slice(0, 5)
  return <div className="ledger-columns">
    <section className="ledger-team" aria-labelledby={id + '-pressure'}>
      <header className="ledger-team-heading"><h3 id={id + '-pressure'}>{opponent.team.name} ban pressure</h3></header>
      <p className="ledger-note">Observed bans across {ledger.board.length} earlier {ledger.board.length === 1 ? 'game' : 'games'}. First-phase bans are marked separately.</p>
      {ledger.board.some((game) => game.draftNotes?.length) && <p className="ledger-note">Counts use the available ban records. First-phase counts require confirmed phase information. See Earlier drafts for source notes.</p>}
      {!repeated.length && <p className="ledger-note">{shown.length ? 'No bans repeated. Showing earlier bans.' : 'No opponent bans recorded yet.'}</p>}
      <ul className="ledger-ban-list">
        {shown.map((entry) => (
          <li key={entry.champion}>
            <div><strong>{entry.champion}</strong><span className="ledger-count">{entry.games.length}/{ledger.board.length} games</span></div>
            <p>Banned in {entry.games.map((game) => 'G' + game).join(', ')}{entry.locked ? ' · Already locked' : ''}</p>
            <p>First phase · {entry.firstPhaseGames.length ? entry.firstPhaseGames.map((game) => 'G' + game).join(', ') : 'none confirmed'}</p>
            {entry.target && <p>{entry.target.player} played it in {entry.target.count}/{entry.target.games} prior games.</p>}
          </li>
        ))}
      </ul>
    </section>
    <section className="ledger-team" aria-labelledby={id + '-targets'}>
      <header className="ledger-team-heading"><h3 id={id + '-targets'}>Candidate bans</h3></header>
      <p className="ledger-note">Ranked by the opponent’s historical use of still-open comfort champions. A ban removes the option for both teams in Game {ledger.targetGame}.</p>
      {ledger.banTargets.length === 0 && <p className="ledger-note">No open opponent comfort picks meet the history threshold.</p>}
      <ul className="ledger-ban-list">
        {ledger.banTargets.map((entry) => (
          <li key={entry.champion}>
            <div><strong>{entry.champion}</strong><span className="ledger-count">{entry.affected.length}/{opponent.remaining} open options</span></div>
            {entry.affected.map((player) => (
              <p key={player.player}>{player.player}{player.role ? ' · ' + player.role : ''} · {player.count}/{player.games} prior games · {player.remainingBefore - 1} comfort picks left after ban</p>
            ))}
            {entry.ownShare > 0 && <p>Also in your team’s prior history.</p>}
            <button type="button" className="secondary-button candidate-add" disabled={!canAdd(entry.champion)} aria-label={'Shortlist ' + entry.champion} onClick={() => addBan(entry.champion)}>Add to shortlist</button>
          </li>
        ))}
      </ul>
    </section>
  </div>
}

function SeriesBoard({ ledger }: { ledger: Ledger }) {
  return <div>
    <p className="ledger-note">Picks from earlier games are locked for both teams.</p>
    {ledger.board.length === 0 && <p className="ledger-note">There are no earlier drafts yet.</p>}
    <div className="ledger-board">
      {ledger.board.map((game) => (
        <section className="ledger-team board-game" key={game.gameNumber}>
          <header className="ledger-team-heading"><h3>Game {game.gameNumber}</h3>{game.patch && <span>Patch {game.patch}</span>}</header>
          {game.draftNotes?.map((note) => <p className="ledger-note" key={note}>{note}</p>)}
          {game.teams.map((team) => (
            <div className="board-team" key={team.teamId}>
              <h4>{team.teamName}</h4>
              <ul>{team.picks.map((pick) => (
                <li key={pick.slot}><span className="ledger-count">{pick.slot}</span><strong>{pick.champion}</strong>{pick.player && <small>{pick.player}</small>}</li>
              ))}</ul>
              {team.bans.length > 0 && <details className="board-bans">
                <summary>Bans · {team.bans.length}</summary>
                <ul>{team.bans.map((ban) => <li key={ban.slot}>
                  <span className="ledger-count">{ban.slot}</span><strong>{ban.champion}</strong>
                  <small>{ban.phase ? 'Phase ' + ban.phase : 'Phase unconfirmed'}
                    {ban.source && (ban.source === 'grid-start-snapshot' ? ' · GRID snapshot' : ' · Independent record')}
                  </small>
                </li>)}</ul>
              </details>}
            </div>
          ))}
        </section>
      ))}
    </div>
  </div>
}

function poolsWithRoles(pools: Ledger['pools'], roles: RolePreferences): Ledger['pools'] {
  const rank = (role?: Role) => role ? ROLES.indexOf(role) : ROLES.length
  function setRoles(pool: TeamPools): TeamPools {
    return { ...pool, players: pool.players.map((player) => ({
      ...player, role: (roles[roleKey(pool.team.id, player.playerId)] ?? player.role) || undefined,
    })).sort((a, b) => rank(a.role) - rank(b.role)) }
  }
  return [setRoles(pools[0]), setRoles(pools[1])]
}

export function SeriesLedger({ original, input, champions, comparison, stale, editorId, knownFormat, study, editableRoles }: {
  input: WorkspaceInput; champions: string[];
  original: Ledger; comparison?: PlanComparison; stale: boolean; editorId: string; knownFormat: boolean; study: StudyContext; editableRoles: boolean;
}) {
  const id = useId()
  const [section, setSection] = useState<Section>('pools')
  const [useEdited, setUseEdited] = useState(true)
  const [poolRole, setPoolRole] = useState<PoolRole>('')
  const [patchPreference, setPatchPreference] = useState('')
  const [bansByGame, setBansByGame] = useState<Record<number, string[]>>({})
  const [notesByGame, setNotesByGame] = useState<Record<number, BranchNote>>({})
  const [studySection, setStudySection] = useState<'shift' | 'evidence'>()
  const { roles, saveRoles } = useContext(RolePreferencesContext)
  const edited = comparison?.edit && comparison.ledger
  const selectedEdit = useEdited ? edited : undefined
  const source = selectedEdit ?? original
  const patches = useMemo(() => {
    const historical = [...input.planHistories, ...input.opponentHistories].flatMap((history) => [...(history.patches?.keys() ?? [])])
    if (original.patch) historical.push(original.patch)
    return [...new Set(historical)].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  }, [input, original.patch])
  const historyPatch = patches.includes(patchPreference) ? patchPreference : undefined
  const edit = selectedEdit && comparison?.edit?.locks.find((lock) => lock.edited)
  const scoped = useMemo(() => {
    if (!historyPatch) return source
    const series = edit ? { ...input.series, games: applyEdit(input.series.games, edit).games } : input.series
    return ledgerFromInput({ ...input, series }, { historyPatch })
  }, [edit, historyPatch, input, source])
  const ledger = editableRoles ? { ...scoped, pools: poolsWithRoles(scoped.pools, roles) } : scoped
  const bans = bansByGame[ledger.targetGame] ?? []
  const note = notesByGame[ledger.targetGame] ?? { trigger: '', response: '' }
  const nameOf = (champion: string) => input.catalog.byKey.get(championKey(champion)) ?? championKey(champion)
  const locks = new Map(ledger.locked.map((lock) => [nameOf(lock.champion), lock]))
  const shortlist = summarizeShortlist(ledger, bans, locks, nameOf, comparison, !!selectedEdit)
  const choices = champions.filter((champion) => !locks.has(champion) && !bans.includes(champion))
  const canAddBan = (champion: string) => bans.length < MAX_BANS && choices.includes(nameOf(champion))
  const updateBans = (next: string[]) => setBansByGame({ ...bansByGame, [ledger.targetGame]: next })
  const addBan = (champion: string) => { if (canAddBan(champion)) updateBans([...bans, nameOf(champion)]) }
  const onRole = (teamId: string) => editableRoles
    ? (playerId: string, role: Role | '') => saveRoles({ [roleKey(teamId, playerId)]: role })
    : undefined
  return <section className="series-ledger" aria-labelledby={id}>
    <header className="ledger-header">
      <div>
        <p className="result-kicker">Game {ledger.targetGame} preparation</p>
        <h2 id={id}>Series ledger</h2>
        <p className="ledger-note">{ledger.locked.length} locked champions across {ledger.board.length} earlier {ledger.board.length === 1 ? 'draft' : 'drafts'}{ledger.patch ? ' · Patch ' + ledger.patch : ''}.</p>
      </div>
      <div className="ledger-actions">
        <a className="secondary-button" href={'#' + editorId}>Edit and compare plans</a>
        <button className="secondary-button" type="button" onClick={() => window.print()}>Print prep sheet</button>
      </div>
    </header>
    {edited && <div className="ledger-scenarios" role="group" aria-label="Ledger scenario">
      <button type="button" className="secondary-button" aria-pressed={!useEdited} onClick={() => setUseEdited(false)}>Original draft</button>
      <button type="button" className="secondary-button" aria-pressed={useEdited} onClick={() => setUseEdited(true)}>{stale ? 'Previous edit' : 'After edit'}</button>
    </div>}
    <nav className="view-switch ledger-nav" aria-label="Series ledger sections">
      <button type="button" aria-pressed={section === 'pools'} onClick={() => setSection('pools')}>Remaining pools</button>
      <button type="button" aria-pressed={section === 'bans'} onClick={() => setSection('bans')}>Ban pressure</button>
      <button type="button" aria-pressed={section === 'picks'} onClick={() => setSection('picks')}>Pick cost and denial</button>
      <button type="button" aria-pressed={section === 'board'} onClick={() => setSection('board')}>Earlier drafts</button>
      <button type="button" aria-pressed={section === 'shift'} onClick={() => { setStudySection('shift'); setSection('shift') }}>Game 3+ shift</button>
      <button type="button" aria-pressed={section === 'evidence'} onClick={() => { setStudySection('evidence'); setSection('evidence') }}>Evidence</button>
    </nav>
    {(section === 'pools' || section === 'bans' || section === 'picks') && <div className="ledger-filters">
      {patches.length > 0 && <label>History patch
        <select value={historyPatch ?? ''} onChange={(event) => setPatchPreference(event.target.value)}>
          <option value="">All prior patches</option>
          {patches.map((patch) => <option key={patch}>{patch}</option>)}
        </select>
      </label>}
      {section === 'pools' && <label>Pool role
        <select value={poolRole} onChange={(event) => setPoolRole(event.target.value as PoolRole)}>
          <option value="">All roles</option>
          {ROLES.map((role) => <option key={role}>{role}</option>)}
          <option value="unassigned">Unassigned</option>
        </select>
      </label>}
    </div>}
    {section === 'pools' && <div>
      <p className="ledger-note ledger-method">Comfort picks are champions a player used at least {ledger.minGames} times before the series. Counts show familiarity, not likelihood.</p>
      <div className="ledger-columns">
        <PoolTeam key={ledger.pools[0].team.id + poolRole} pool={ledger.pools[0]} label="Planning team" minGames={ledger.minGames} role={poolRole} onRole={onRole(ledger.pools[0].team.id)} />
        <PoolTeam key={ledger.pools[1].team.id + poolRole} pool={ledger.pools[1]} label="Opponent" minGames={ledger.minGames} role={poolRole} onRole={onRole(ledger.pools[1].team.id)} />
      </div>
    </div>}
    {section === 'bans' && <>
      <BanPlanner targetGame={ledger.targetGame} shortlist={shortlist} choices={choices} stale={stale} note={note}
        onNote={(next) => setNotesByGame({ ...notesByGame, [ledger.targetGame]: next })}
        onAdd={addBan} onRemove={(champion) => updateBans(bans.filter((ban) => ban !== champion))} />
      <BanPanel ledger={ledger} canAdd={canAddBan} addBan={addBan} />
    </>}
    {section === 'picks' && <PickPanel ledger={ledger} knownFormat={knownFormat} />}
    {section === 'board' && <SeriesBoard ledger={ledger} />}
    {studySection && <div hidden={section !== studySection}>
      <ScoutingView context={study} section={studySection} opponent={original.pools[1].team.name} />
    </div>}
    <PrepSheet ledger={ledger} study={study} shortlist={shortlist} note={note} edited={!!selectedEdit} stale={stale} knownFormat={knownFormat} />
  </section>
}
