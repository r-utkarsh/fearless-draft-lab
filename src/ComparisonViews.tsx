import { useId } from 'react'
import { findingText } from './recorded-summary'
import type { DraftSetup, PlanComparison, RecordedComparison } from '../cli/fearless/workspace-types.ts'
import type { DenialEvidence, ResponseEvaluation } from '../cli/fearless/plans.ts'

function planName({ id, label }: { id: string; label: string }) {
  const name = 'Plan ' + id
  return label === name ? name : name + ' · ' + label
}

function Badge({ label, tone }: { label: string; tone: 'teal' | 'red' | 'muted' }) {
  return <span className={'badge ' + tone}>{label}</span>
}

function Evidence({ value, opponent }: { value: DenialEvidence; opponent: string }) {
  const { earlierBans, opponentPriorUsage, opponentZeroUsage, opponentMissingHistory } = value
  const anyHistory = opponentPriorUsage.length > 0 || opponentZeroUsage.length > 0
  return (
    <dl className="evidence">
      <div>
        <dt>Earlier bans</dt>
        <dd>{earlierBans.length ? earlierBans.map((ban) => (
          <span className="evidence-line" key={ban.gameNumber + ':' + ban.slot}>
            G{ban.gameNumber} · Slot {ban.slot} · {ban.teamName}
            <span className={'ban-owner ' + (ban.byOpponent ? 'opponent' : '')}>{ban.byOpponent ? 'Opponent' : 'Own team'}</span>
          </span>
        )) : 'None in earlier drafts'}</dd>
      </div>
      <div>
        <dt>{opponent} familiarity</dt>
        <dd>
          {opponentPriorUsage.length
            ? opponentPriorUsage.map((usage) => usage.player + ' ' + usage.count + '/' + usage.games).join(' · ')
            : anyHistory ? '0 observed games' : 'Unknown'}
          {(opponentZeroUsage.length > 0 || opponentMissingHistory.length > 0) && (
            <details className="history">
              <summary>Full player history</summary>
              {opponentZeroUsage.length > 0 && (
                <p>Zero observed · {opponentZeroUsage.map((usage) => usage.player + ' 0/' + usage.games).join(' · ')}</p>
              )}
              {opponentMissingHistory.length > 0 && <p>Unknown · {opponentMissingHistory.join(', ')}</p>}
            </details>
          )}
        </dd>
      </div>
    </dl>
  )
}

export function BlindView({ data, setup, target, manual = false }: { data: PlanComparison; setup: DraftSetup; target: number; manual?: boolean }) {
  const edit = data.edit
  const id = useId()
  const blocked = data.plans.filter(({ before }) => !before.available)
  return (
    <>
      <div className="mode-note">
        <span className="mode-marker" aria-hidden="true" />
        <div><strong>{manual ? 'Game ' + target + ' preparation' : 'Game ' + target + ' is hidden'}</strong><p>Availability uses earlier-game lockouts. Repair evidence also uses pre-series player history.</p></div>
        {data.targetSides && <span className="side-note">{data.targetSides.blue} blue side <small>Game {target} map side from metadata. Draft order is not inferred.</small></span>}
      </div>

      {(edit || blocked.length > 0) && <div className={edit ? 'analysis-grid' : undefined}>
        {edit && <section className="panel lockout" aria-labelledby={id + '-lockout'}>
          <header className="panel-head"><p className="eyebrow">Lockout source</p><Badge label="Locked" tone="red" /></header>
          <h2 id={id + '-lockout'}>{edit.locks.map((lock) => lock.champion).join(', ')}</h2>
          {edit.locks.map((lock) => (
            <p key={lock.champion} className="lock-source">Game {lock.gameNumber} · Slot {lock.slot} · {lock.teamName}</p>
          ))}
          <dl className="lock-facts">
            {edit.locks.map((lock) => (
              <div key={lock.champion}><dt>Edited pick</dt><dd>{lock.player ? lock.player + ' · ' : ''}{edit.originalChampion} → {lock.champion}</dd></div>
            ))}
            {blocked.length > 0 && <div><dt>Blocked plans</dt><dd>{blocked.map(({ before }) => planName(before.plan)).join(', ')}</dd></div>}
            {edit.freed.length > 0 && <div><dt>Freed by edit</dt><dd className="freed">{edit.freed.join(', ')}</dd></div>}
          </dl>
          <p className="lock-foot">Under hard Fearless, a champion picked in a completed game is locked for both teams.</p>
        </section>}

        <section className="panel repairs" aria-labelledby={id + '-repairs'}>
          <header className="panel-head">
            <div><h2 id={id + '-repairs'}>Repair options</h2><p>Single-champion replacements based on prior player history.</p></div>
          </header>
          {data.repairs.length === 0 && <p className="panel-foot">{blocked.length ? 'No available single-slot replacements were found in prior player history.' : 'All plans remain available after the edit.'}</p>}
          {data.repairs.map(({ before, evidence, freedByEdit, priorCount, priorGames, player, planId }) => (
            <article className="repair" key={before.plan.id}>
              <div className="repair-head">
                <div>
                  <h3>{before.plan.slots.map((slot) => slot.champion).join(' + ')}</h3>
                  <p>Plan {planId} · {player} · {priorCount}/{priorGames} prior games {freedByEdit && <span className="freed">· Freed by edit</span>}</p>
                </div>
                <Badge label={before.available ? 'Available' : 'Blocked'} tone={before.available ? 'teal' : 'red'} />
              </div>
              {!before.available && <p className="blocked-detail">Still locked: {before.slots.filter((slot) => !slot.available).map(({ slot }) => slot.champion).join(', ')}</p>}
              <Evidence value={evidence} opponent={setup.opponent} />
            </article>
          ))}
          <p className="panel-foot">Earlier bans are warning signs. Prior counts describe familiarity across the available history.</p>
        </section>
      </div>}

      <section className="plans" aria-labelledby={id + '-plans'}>
        <h2 id={id + '-plans'}>{edit ? 'Original plans' : 'Draft plans'}</h2>
        <div className="plan-grid">
          {data.plans.map(({ before, originalAvailable, evidence }) => (
            <article className="panel plan" key={before.plan.id}>
              <div className="panel-head"><p className="eyebrow">{planName(before.plan)}</p><Badge label={before.available ? 'Available' : 'Blocked'} tone={before.available ? 'teal' : 'red'} /></div>
              <h3>{before.plan.slots.map((slot) => slot.champion).join(' + ')}</h3>
              <ul className="plan-lineup">
                {before.slots.map(({ slot, priorCount, priorGames }) => (
                  <li key={slot.player}>
                    <span>{slot.player} · {slot.role} · {slot.champion}</span>
                    {priorGames > 0 && <span className="lineup-count" title="Prior games">{priorCount}/{priorGames}</span>}
                  </li>
                ))}
              </ul>
              {edit && <p>Original draft: {originalAvailable ? 'available' : 'blocked'} · After edit: {before.available ? 'available' : 'blocked'}</p>}
              {before.slots.flatMap(({ lockedBy }) => lockedBy ? [
                <p key={lockedBy.champion} className="blocked-detail">{lockedBy.champion} locked by {lockedBy.teamName} · G{lockedBy.gameNumber} slot {lockedBy.slot}{lockedBy.edited ? ' · Edited pick' : ''}</p>
              ] : [])}
              <details className="plan-evidence">
                <summary>Champion evidence</summary>
                {evidence.map((value) => <div className="plan-champion" key={value.champion}><h4>{value.champion}</h4><Evidence value={value} opponent={setup.opponent} /></div>)}
              </details>
            </article>
          ))}
        </div>
      </section>
    </>
  )
}

const verdicts = {
  'blocked-before-draft': 'Blocked before draft',
  denied: 'Denied',
  'assignment-mismatch': 'Assignment mismatch',
  'not-denied': 'Survives',
  undetermined: 'Undetermined',
} as const

function DraftTeams({ data }: { data: RecordedComparison }) {
  const firstPickTeam = data.actions.find(({ kind }) => kind === 'pick')?.teamName
  const teams = [...new Set(data.actions.map(({ teamName }) => teamName))]
    .map((name) => {
      const actions = data.actions.filter(({ teamName }) => teamName === name)
      return { name, actions, side: actions[0].metaSide, first: name === firstPickTeam }
    })
    .sort((a, b) => Number(b.side === 'blue') - Number(a.side === 'blue'))
  const decisiveBans = new Set([...data.repairs, ...data.plans]
    .flatMap(({ findings }) => findings)
    .filter(({ outcome, action }) => outcome.startsWith('denied-') && action?.kind === 'ban')
    .map(({ action }) => action?.slot))
  const isReference = (slot: number) => data.firstConflictSlot !== undefined && slot >= data.firstConflictSlot
  const freedBans = new Set(data.freedBanSlots)

  return teams.map(({ name, actions, side, first }) => (
    <section className="draft-team" key={name} aria-label={name}>
      <header>
        <h3>{side && <span className={'team-dot ' + side} aria-hidden="true" />}{name}</h3>
        <span className="draft-side">{side === 'blue' ? 'Blue side' : side === 'red' ? 'Red side' : 'Side unconfirmed'} · {first ? 'Drafted first' : 'Drafted second'}</span>
      </header>
      <h4>Bans</h4>
      <ul className="draft-bans">
        {actions.filter(({ kind }) => kind === 'ban').map(({ slot, champion, source }) => (
          <li key={slot} className={isReference(slot) || freedBans.has(slot) ? 'reference-row' : decisiveBans.has(slot) ? 'decisive-ban' : undefined}>
            <span className="draft-slot">{slot}</span>{champion}
            {isReference(slot) && <span className="draft-reference">Reference only</span>}
            {freedBans.has(slot) && <span className="draft-reference">Freed ban</span>}
            {source && <span className="draft-reference">{source === 'grid-start-snapshot' ? 'GRID snapshot' : 'Independent record'}</span>}
          </li>
        ))}
      </ul>
      <h4>Picks</h4>
      <ol className="draft-picks">
        {actions.filter(({ kind }) => kind === 'pick').map(({ slot, champion, player }) => (
          <li key={slot} value={slot} className={isReference(slot) ? 'reference-row' : undefined}>
            <span className="draft-slot">{slot}</span><strong>{champion}</strong><span>{player ?? 'Unknown player'}</span>
            {isReference(slot) && <span className="draft-reference">Reference only</span>}
          </li>
        ))}
      </ol>
    </section>
  ))
}

function ResponseRows({ results, original, plans }: { results: ResponseEvaluation[]; original?: boolean; plans: PlanComparison['plans'] }) {
  return results.map(({ plan, verdict, findings, assignment }) => {
    const played = verdict === 'not-denied' && findings.every(({ outcome }) => outcome === 'secured')
    const tone = verdict === 'not-denied' ? 'teal' : verdict === 'undetermined' ? 'muted' : 'red'
    return (
      <article className="response-row" key={plan.id}>
        <div className="repair-head">
          <div>
            <p className="eyebrow">{original ? planName(plan) : 'Plan ' + plan.id.split('-')[0]}</p>
            <h4>{plan.slots.map((slot) => slot.champion).join(' + ')}</h4>
          </div>
          <Badge label={played ? 'Played as planned' : verdict === 'not-denied' && assignment === 'unknown' ? 'Assignment unknown' : verdicts[verdict]} tone={tone} />
        </div>
        <ul className="findings">
          {verdict === 'blocked-before-draft' && plans.find(({ before }) => before.plan.id === plan.id.split('-')[0])?.before.slots
            .flatMap(({ lockedBy }) => lockedBy && plan.slots.some((slot) => slot.champion === lockedBy.champion) ? [
              <li className="decisive-finding" key={lockedBy.champion}>{lockedBy.champion} locked by {lockedBy.teamName} · G{lockedBy.gameNumber} slot {lockedBy.slot}</li>,
            ] : [])}
          {findings.filter((finding) => verdict !== 'blocked-before-draft' || finding.outcome !== 'untouched').map((finding) => (
            <li key={finding.slot.champion} className={finding.outcome.startsWith('denied-') ? 'decisive-finding' : undefined}>{findingText(finding)}</li>
          ))}
        </ul>
      </article>
    )
  })
}

export function RecordedView({ data, blind, target, team }: { data: RecordedComparison; blind: PlanComparison; target: number; team: string }) {
  return (
    <>
      <div className="mode-note reveal-note">
        <span className="mode-marker" aria-hidden="true" />
        <div>
          <strong>Recorded Game {target} revealed</strong>
          <p>The historical picks and bans are replayed in order under {blind.edit ? 'the edited' : 'the original'} earlier-game lockouts.</p>
        </div>
        <span className="side-note">{data.actionsChecked}/{data.actions.length} legal actions
          {data.freedBanSlots.length > 0 && <small>{data.freedBanSlots.length} {data.freedBanSlots.length === 1 ? 'ban' : 'bans'} set aside</small>}
          {data.firstConflictSlot && <small>Reference only from slot {data.firstConflictSlot}</small>}
        </span>
      </div>
      <div className="analysis-grid recorded-grid">
        <section className="panel responses" aria-labelledby="outcomes-title">
          <h2 id="outcomes-title">What survives the draft</h2>
          <p>Survives means the recorded draft left the required champions available to {team} or gave them to the planned players.</p>
          <h3 className="group-label">Repair outcomes</h3>
          <ResponseRows results={data.repairs} plans={blind.plans} />
          {data.repairs.length === 0 && <p>No repair candidates.</p>}
          <h3 className="group-label">Original plans</h3>
          <ResponseRows results={data.plans} plans={blind.plans} original />
        </section>

        <section className="panel draft" aria-labelledby="draft-title">
          <h2 id="draft-title">Recorded Game {target}</h2>
          <p className="draft-intro">Slot numbers show the order the draft was played in.</p>
          {data.draftNotes?.map((note) => <p className="draft-intro" key={note}>{note}</p>)}
          <DraftTeams data={data} />
        </section>
      </div>
    </>
  )
}
