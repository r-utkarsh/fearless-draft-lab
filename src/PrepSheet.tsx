import type { Ledger } from '../cli/fearless/ledger.ts'
import type { BanShortlist, BranchNote } from './ban-shortlist'
import type { StudyContext } from './ScoutingView'

const percentage = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 })

export function PrepSheet({ ledger, study, shortlist, note, edited, stale, knownFormat }: {
  ledger: Ledger; study: StudyContext; shortlist: BanShortlist; note: BranchNote; edited: boolean; stale: boolean; knownFormat: boolean;
}) {
  const [team, opponent] = ledger.pools
  return <article className="ledger-print">
    <header>
      <p>Fearless Draft Lab · Prep sheet</p>
      <h1>{team.team.name} vs {opponent.team.name}</h1>
      <p>Game {ledger.targetGame}{knownFormat && ' · Best of ' + ledger.bestOf}{ledger.patch && ' · Patch ' + ledger.patch}
        {edited ? stale ? ' · Previous edit' : ' · After edit' : ' · Original draft'}</p>
      <p>{ledger.historyPatch ? 'Player history on patch ' + ledger.historyPatch : 'Player history across all prior patches'}</p>
    </header>
    <div className="prep-columns">
      {ledger.pools.map((pool) => (
        <section key={pool.team.id}>
          <h2>{pool.team.name} comfort picks</h2>
          {pool.players.length ? <ul>{pool.players.map((player) => {
            const open = player.comfort.filter((pick) => !pick.lockedBy)
            return <li key={player.playerId}>
              <strong>{player.player}{player.role ? ' · ' + player.role : ''}</strong> · {open.length}/{player.comfort.length} open
              <br />{open.length ? open.slice(0, 3).map((pick) => pick.champion + ' ' + pick.count + '/' + player.games).join(' · ') : 'No open comfort picks'}
            </li>
          })}</ul> : <p>No player history available.</p>}
        </section>
      ))}
      {shortlist.bans.length > 0 ? <section>
        <h2>Game {ledger.targetGame} ban shortlist</h2>
        <ol>{shortlist.bans.map(({ champion, lockedBy }) => <li key={champion}>
          <strong>{champion}</strong>{lockedBy && ' · Locked in G' + lockedBy.gameNumber + ', slot ' + lockedBy.slot}
        </li>)}</ol>
        <p>Open options removed · {shortlist.teams.map(({ team, affected, open }) => team.name + ' ' + affected + '/' + open).join(' · ')}</p>
      </section> : <section>
        <h2>Candidate bans</h2>
        {ledger.banTargets.length ? <ul>{ledger.banTargets.slice(0, 5).map((ban) => (
          <li key={ban.champion}><strong>{ban.champion}</strong> · {ban.affected.length}/{opponent.remaining} opponent options
            <br />{ban.affected.slice(0, 3).map((player) => player.player + ' ' + player.count + '/' + player.games).join(' · ')}
          </li>
        ))}</ul> : <p>No open candidates meet the history threshold.</p>}
      </section>}
      {ledger.gamesAfterTarget > 0 && <section>
        <h2>Pick cost and denial</h2>
        <p>Combined shares of players’ prior games</p>
        {ledger.pickValues.length ? <ul>{ledger.pickValues.slice(0, 5).map((pick) => (
          <li key={pick.champion}><strong>{pick.champion}</strong> · {percentage.format(pick.cost)} cost · {percentage.format(pick.denial)} denial</li>
        ))}</ul> : <p>No open candidates meet the history threshold.</p>}
      </section>}
    </div>
    <section>
      <h2>Earlier picks · {ledger.locked.length} locked champions</h2>
      {ledger.board.length ? <ul>{ledger.board.map((game) => (
        <li key={game.gameNumber}><strong>Game {game.gameNumber}</strong> · {game.teams.map((side) =>
          side.teamName + ' ' + (side.picks.map((pick) => pick.champion).join(', ') || '—')).join(' / ')}</li>
      ))}</ul> : <p>No earlier games entered.</p>}
    </section>
    {shortlist.plans.length > 0 && <section>
      <h2>{stale ? 'Previous plan comparison' : 'Plan availability'}</h2>
      <ul>{shortlist.plans.map(({ plan, available, banned }) => (
        <li key={plan.id}><strong>{plan.label}</strong> · {!available ? 'Blocked by earlier picks' : banned.length ? 'Blocked by shortlist' : 'Available'} · {plan.slots.map((slot) => slot.champion).join(' + ')}</li>
      ))}</ul>
    </section>}
    {(note.trigger.trim() || note.response.trim()) && <section className="prep-note">
      <h2>Draft response note</h2>
      {note.trigger.trim() && <p><strong>If</strong> {note.trigger.trim()}</p>}
      {note.response.trim() && <p><strong>Our response</strong> · {note.response.trim()}</p>}
    </section>}
    <footer>Comfort picks require at least {ledger.minGames} prior games. {study.drafts.length} earlier drafts, {study.actions} actions, {study.issueCount} reported issues.
      {!!study.reference?.compared && <> Independent draft check matched {study.reference.matched}/{study.reference.compared} actions.</>}
      {ledger.board.flatMap((game) => game.draftNotes?.map((note) => <p key={game.gameNumber + note}>Game {game.gameNumber} · {note}</p>) ?? [])}
    </footer>
  </article>
}
