import { useId } from 'react'
import { MAX_BANS, type BanShortlist, type BranchNote } from './ban-shortlist'

export function BanPlanner({ targetGame, shortlist, choices, stale, note, onNote, onAdd, onRemove }: {
  targetGame: number; shortlist: BanShortlist; choices: string[]; stale: boolean;
  note: BranchNote; onNote: (note: BranchNote) => void;
  onAdd: (champion: string) => void; onRemove: (champion: string) => void;
}) {
  const id = useId()
  const full = shortlist.bans.length >= MAX_BANS
  return <section className="ledger-team ban-planner" aria-labelledby={id}>
    <header className="ledger-team-heading"><h3 id={id}>Game {targetGame} ban shortlist</h3><span>{shortlist.activeCount}/{MAX_BANS} active</span></header>
    <div className="ledger-filters">
      <label>Add a ban
        <select value="" disabled={full || choices.length === 0} onChange={(event) => onAdd(event.target.value)}>
          <option value="" disabled>{full ? 'Remove a selection to add another' : choices.length ? 'Choose a champion' : 'No champions available'}</option>
          {choices.map((champion) => <option key={champion}>{champion}</option>)}
        </select>
      </label>
    </div>
    {full && shortlist.activeCount < MAX_BANS && <p className="ledger-note">The shortlist retains locked selections for the original scenario. Remove one to add another ban.</p>}
    {shortlist.bans.length ? <ol className="ledger-ban-list shortlist-entries">
      {shortlist.bans.map(({ champion, lockedBy }) => <li key={champion}>
        <div><span><strong>{champion}</strong>
          {lockedBy && <small>Locked in G{lockedBy.gameNumber}, slot {lockedBy.slot}</small>}</span>
          <button type="button" className="secondary-button" aria-label={'Remove ' + champion + ' from shortlist'} onClick={() => onRemove(champion)}>Remove</button></div>
      </li>)}
    </ol> : <p className="ledger-note">Choose a champion or add a candidate from the list below.</p>}
    {shortlist.bans.length > 0 && <div className="shortlist-impact" aria-live="polite">
      <p className="ledger-note">Player comfort options this shortlist removes in Game {targetGame}</p>
      <ul>{shortlist.teams.map(({ team, affected, open }) => <li key={team.id}>
        <strong>{team.name}</strong> · {affected}/{open} open options removed
      </li>)}</ul>
      {shortlist.plans.length > 0 && <>
        <h4>{stale ? 'Previous plan comparison' : 'Plan availability'}</h4>
        <ul>{shortlist.plans.map(({ plan, available, banned }) => <li key={plan.id}>
          <strong>{plan.label}</strong> · {!available ? 'Blocked by earlier picks' : banned.length ? 'Blocked by shortlist · ' + banned.join(', ') : 'Available'}
        </li>)}</ul>
      </>}
    </div>}
    <details className="branch-note">
      <summary>Draft response note</summary>
      <div className="branch-note-fields">
        <label>If the opponent…
          <input value={note.trigger} maxLength={80} onChange={(event) => onNote({ ...note, trigger: event.target.value })} />
        </label>
        <label>Our response
          <input value={note.response} maxLength={80} onChange={(event) => onNote({ ...note, response: event.target.value })} />
        </label>
      </div>
    </details>
  </section>
}
