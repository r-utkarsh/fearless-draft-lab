import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { writeDemoLeague } from './fearless/demo-league.ts'

let server
let browser
let url = process.env.FEARLESS_PAGES_URL
const published = Boolean(url)

before(async () => {
  if (!url) {
    server = await preview({
      mode: 'pages',
      base: '/fearless-draft-lab/',
      build: { outDir: 'dist-pages' },
      preview: { host: '127.0.0.1', port: 0 },
    })
    url = 'http://127.0.0.1:' + server.httpServer.address().port + '/fearless-draft-lab/'
  }
  browser = await chromium.launch()
})

after(async () => {
  try {
    await browser?.close()
  } finally {
    await server?.close()
  }
})

test('Game 4 compares, prints one sheet, then loads the recorded draft on reveal', async () => {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    const requests = []
    page.on('request', (request) => requests.push(request.url()))
    const replays = () => requests.filter((request) => request.endsWith('_recorded.json'))

    await page.goto(url)
    const previewImage = await page.locator('meta[property="og:image"]').getAttribute('content')
    assert.ok(previewImage)
    const imagePath = new URL(previewImage).pathname.split('/').at(-1)
    const image = await page.request.get(new URL(imagePath, new URL('.', page.url())).href)
    assert.equal(image.status(), 200)
    assert.match(image.headers()['content-type'], /^image\/png/)
    await page.getByRole('button', { name: 'Load Game 4 example' }).click()
    await page.getByText(/30 locked champions across 3 earlier drafts/).waitFor()
    assert.equal(replays().length, 0)
    assert.ok(!requests.some((request) => request.endsWith('/team-history.json')))

    const pool = page.getByRole('region', { name: 'Planning team remaining pools' })
    const player = pool.locator('details').filter({ hasText: 'Tidewall' })
    const allGames = await player.getByText(/\d+ prior games/).innerText()
    await page.getByLabel('History patch').selectOption('16.21')
    assert.notEqual(await player.getByText(/\d+ prior games/).innerText(), allGames)
    await page.getByLabel('Pool role').selectOption('Top')
    assert.equal(await pool.locator('details').count(), 1)
    await page.getByLabel('Pool role').selectOption('unassigned')
    await pool.getByText('No players match this role.').waitFor()
    await page.getByLabel('Pool role').selectOption('')
    await page.getByRole('button', { name: 'Earlier drafts' }).click()
    const earlier = page.getByRole('heading', { name: 'Game 1', exact: true }).locator('..').locator('..')
    const bans = earlier.locator('.board-bans').first()
    await bans.locator('summary').click()
    await bans.getByText('Phase 2').first().waitFor()

    await page.getByRole('button', { name: 'Game 3+ shift' }).click()
    await page.getByRole('rowheader', { name: 'Second phase · comfort' }).waitFor()
    await page.getByRole('button', { name: 'Evidence', exact: true }).click()
    await page.getByText(/3 drafts · 60 actions · \d+ reported issues/).waitFor()
    await page.getByText('Excluded opponent games').waitFor()
    assert.equal(replays().length, 0)

    await page.getByRole('button', { name: 'Pick cost and denial' }).click()
    await page.getByRole('columnheader', { name: 'Denial value' }).waitFor()
    await page.getByText(/removes it for both teams in up to 1 later game\./).waitFor()
    await page.getByRole('button', { name: 'Ban pressure' }).click()
    const shortlist = page.getByRole('region', { name: 'Game 4 ban shortlist' })
    await shortlist.getByLabel('Add a ban').selectOption('Fiora')
    await shortlist.getByText('1/5 active').waitFor()
    assert.equal(await shortlist.getByLabel('Add a ban').locator('option').filter({ hasText: /^Fiora$/ }).count(), 0)
    await shortlist.getByText('Draft response note').click()
    await shortlist.getByLabel('If the opponent…').fill('takes the front line early')
    await shortlist.getByLabel('Our response').fill('Hold engage for the second rotation.')
    await page.getByRole('button', { name: 'Compare plans' }).click()
    await page.getByRole('heading', { name: 'Plan A is blocked. Plan B opens up.' }).waitFor()
    await page.getByRole('button', { name: 'After edit' }).waitFor()
    await shortlist.getByText('Locked in G1, slot 7').waitFor()
    await shortlist.getByText('0/5 active').waitFor()
    await page.getByRole('button', { name: 'Original draft' }).click()
    await shortlist.getByText(/Side-lane pressure · Blocked by shortlist · Fiora/).waitFor()
    await page.getByRole('button', { name: 'After edit' }).click()
    await shortlist.getByLabel('Add a ban').selectOption('Rakan')
    await shortlist.getByText(/Front-to-back engage · Blocked by shortlist · Rakan/).waitFor()
    assert.equal(await shortlist.getByText(/open options removed/).count(), 2)
    assert.equal(replays().length, 0)

    await page.emulateMedia({ media: 'print' })
    const sheet = page.locator('.ledger-print:visible')
    await sheet.getByText(/Game 4.*After edit/).waitFor()
    await sheet.getByText(/Player history on patch 16\.21/).waitFor()
    await sheet.getByText(/Front-to-back engage · Blocked by shortlist/).waitFor()
    await sheet.getByText('Hold engage for the second rotation.').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true })
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length, 1)
    await page.emulateMedia({ media: 'screen' })

    await page.getByRole('button', { name: 'Reveal recorded draft' }).click()
    await page.getByRole('heading', { name: 'No repair is confirmed to survive the replay.' }).waitFor()
    assert.equal(replays().length, 1)
    await page.getByRole('button', { name: 'Blind pre-draft' }).click()
    await page.getByRole('button', { name: 'Reveal recorded draft' }).click()
    await page.getByText('Recorded Game 4 revealed').waitFor()
    assert.equal(replays().length, 1)
  } finally {
    await page.close()
  }
})

test('upcoming series respects the cutoff and rejects a locked pick on a narrow touch screen', async () => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  try {
    page.setDefaultTimeout(10000)
    await page.goto(url)
    await page.getByRole('button', { name: 'Plan upcoming series' }).tap()
    const settings = page.getByRole('region', { name: 'Upcoming series', exact: true })
    await settings.getByLabel('Planning team').selectOption('T-OWL')
    await settings.getByLabel('Opponent').selectOption('T-FOX')
    await settings.getByLabel('Series format').selectOption('3')
    await settings.getByLabel('History before (UTC)').fill('2000-01-01')
    await settings.getByRole('button', { name: 'Start series', exact: true }).tap()
    await settings.getByRole('alert').getByText(/no finished game/).waitFor()

    await settings.getByLabel('History before (UTC)').fill('2026-09-18')
    await settings.getByRole('button', { name: 'Start series', exact: true }).tap()
    await page.getByText('Best of 3 · Preparing for Game 1 · Patch 16.21').waitFor()
    await page.getByRole('button', { name: 'Add Game 1 draft' }).tap()
    const owls = page.getByRole('group', { name: 'Harbor Owls · First pick' })
    await owls.getByLabel('Player for pick 1', { exact: true }).selectOption('Tidewall')
    const pick = owls.getByRole('combobox', { name: 'Pick 1', exact: true })
    await owls.getByRole('button', { name: 'Open pick 1 options', exact: true }).tap()
    await owls.getByRole('listbox', { name: 'Pick 1 suggestions' }).waitFor()
    await owls.getByRole('button', { name: 'Close pick 1 options', exact: true }).tap()
    assert.equal(await pick.getAttribute('aria-expanded'), 'false')

    await pick.fill('Rumb')
    await pick.press('ArrowDown')
    await pick.press('Enter')
    assert.equal(await pick.inputValue(), 'Rumble')
    await page.getByRole('button', { name: 'Update preparation' }).tap()
    await page.getByText('Best of 3 · Preparing for Game 2 · Patch 16.21').waitFor()

    await page.getByRole('button', { name: 'Add Game 2 draft' }).tap()
    await page.getByLabel('Game 2 first pick').selectOption('T-FOX')
    const foxes = page.getByRole('group', { name: 'Granite Foxes · First pick' })
    await foxes.getByLabel('Player for pick 1', { exact: true }).selectOption('Cobblejaw')
    const foxPick = foxes.getByRole('combobox', { name: 'Pick 1', exact: true })
    await foxPick.fill('Rumble')
    await page.getByRole('button', { name: 'Update preparation' }).tap()
    await foxes.getByText(/Rumble was picked in Game 1 by Harbor Owls/).waitFor()
    await page.getByText('Best of 3 · Preparing for Game 2 · Patch 16.21').waitFor()
    assert.equal(await foxPick.getAttribute('aria-invalid'), 'true')

    await foxPick.fill('Aatrox')
    await page.getByRole('button', { name: 'Update preparation' }).tap()
    await page.getByText('Best of 3 · Preparing for Game 3 · Patch 16.21').waitFor()
    await page.getByRole('button', { name: 'Pick cost and denial' }).tap()
    await page.getByText(/Game 3 is the last possible game/).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Add Game 3 draft' }).count(), 0)

    await page.getByRole('button', { name: 'Recorded series', exact: true }).tap()
    await page.getByRole('button', { name: 'Plan upcoming series' }).tap()
    await page.getByText('Best of 3 · Preparing for Game 3 · Patch 16.21').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  } finally {
    await page.close()
  }
})

test('recorded plans can be checked and revealed without changing an earlier pick', async () => {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    await page.goto(url)
    await page.getByRole('button', { name: 'Load Game 4 example' }).click()
    await page.getByLabel('Earlier pick to replace (optional)').selectOption('')
    await page.getByRole('button', { name: 'Compare plans' }).click()
    await page.getByRole('heading', { name: 'Plan B is blocked. Plan A stays open.' }).waitFor()
    await page.getByRole('heading', { name: 'Repair options' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'After edit' }).count(), 0)
    await page.getByRole('button', { name: 'Reveal recorded draft' }).click()
    await page.getByText('Recorded Game 4 revealed').waitFor()
    await page.getByText(/under the original earlier-game lockouts/).waitFor()
  } finally {
    await page.close()
  }
})

test('a failed series load replaces the previous preparation and recovers on retry', async () => {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    page.setDefaultTimeout(10000)
    await page.goto(url)
    await page.getByRole('button', { name: 'Load Game 4 example' }).click()
    await page.getByText(/30 locked champions across 3 earlier drafts/).waitFor()
    await page.route('**/DEMO-FINAL_1_T-OWL_3_blind.json', (route) => route.fulfill({ status: 500, body: 'unavailable' }))
    await page.getByRole('combobox', { name: 'Target game', exact: true }).selectOption('3')
    await page.getByRole('alert').getByText('The fictional demo data could not load.').waitFor()
    assert.equal(await page.locator('.series-ledger').count(), 0, 'Game 4 preparation is not shown beside the Game 3 error')
    await page.unroute('**/DEMO-FINAL_1_T-OWL_3_blind.json')
    await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
    await page.getByText(/20 locked champions across 2 earlier drafts/).waitFor()
    assert.equal(await page.getByRole('alert').count(), 0)
  } finally {
    await page.close()
  }
})

test('a saved role carries between recorded and upcoming series and survives reload', async () => {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    await page.goto(url)
    const loadExample = page.getByRole('button', { name: 'Load Game 4 example' })
    await loadExample.click()
    const pool = page.getByRole('region', { name: 'Planning team remaining pools' })
    const player = pool.locator('details').filter({ has: page.getByText('Tidewall', { exact: true }) })
    const recordedRole = player.getByRole('combobox', { name: 'Role for Tidewall' })
    await recordedRole.selectOption('Mid')

    await page.getByRole('button', { name: 'Plan upcoming series' }).click()
    const settings = page.getByRole('region', { name: 'Upcoming series', exact: true })
    await settings.getByLabel('Planning team').selectOption('T-OWL')
    await settings.getByLabel('Opponent').selectOption('T-FOX')
    await settings.getByRole('button', { name: 'Start series', exact: true }).click()
    await page.getByText('Assign player roles').click()
    const upcomingRole = page.getByRole('combobox', { name: 'Role for Tidewall' })
    assert.equal(await upcomingRole.inputValue(), 'Mid')
    await upcomingRole.selectOption('')
    await page.getByRole('button', { name: 'Update preparation' }).click()

    await page.getByRole('button', { name: 'Recorded series', exact: true }).click()
    assert.equal(await recordedRole.inputValue(), '')
    await page.reload()
    await loadExample.click()
    if (!(await player.evaluate((element) => element.open))) await player.locator('summary').click()
    assert.equal(await recordedRole.inputValue(), '')
  } finally {
    await page.close()
  }
})

test('local workspace loads team history and checks Game 1 plans in the browser', { skip: published }, async () => {
  const temp = await realpath(tmpdir())
  const directory = await mkdtemp(join(temp, 'fearless-browser-'))
  const oldData = process.env.STL_DATA_DIR
  let local
  let page
  try {
    writeDemoLeague(directory)
    process.env.STL_DATA_DIR = directory
    local = await preview({ preview: { host: '127.0.0.1', port: 0 } })
    page = await browser.newPage({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    const localUrl = 'http://127.0.0.1:' + local.httpServer.address().port + '/'
    assert.equal((await page.request.get(localUrl + 'api/series', { headers: { Origin: 'https://other.example' } })).status(), 403)
    assert.equal((await page.request.get(localUrl + 'api/workspace')).status(), 405)
    const invalid = await page.request.post(localUrl + 'api/workspace', { data: { seriesId: '../private' } })
    assert.equal(invalid.status(), 400)
    assert.equal((await page.request.post(localUrl + 'api/workspace', { headers: { 'Content-Type': 'application/json' }, data: '{' })).status(), 400)
    assert.equal((await page.request.post(localUrl + 'api/workspace', { data: { value: 'x'.repeat(17_000) } })).status(), 400)
    await page.goto(localUrl)
    const responses = []
    page.on('response', (response) => responses.push(response.url()))
    await page.getByRole('button', { name: 'Plan upcoming series' }).click()
    const settings = page.getByRole('region', { name: 'Upcoming series', exact: true })
    await settings.getByLabel('Planning team').selectOption('T-OWL')
    await settings.getByLabel('Opponent').selectOption('T-FOX')
    await settings.getByLabel('History before (UTC)').fill('2026-09-18')
    await settings.getByRole('button', { name: 'Start series', exact: true }).click()
    await page.getByText('Best of 5 · Preparing for Game 1 · Patch 16.21').waitFor()
    assert.equal(responses.filter((response) => response.endsWith('/api/team')).length, 2)

    for (const id of ['A', 'B']) {
      const plan = page.getByRole('group', { name: 'Plan ' + id, exact: true })
      for (const [row, player, role, champion] of [
        [1, 'Tidewall', 'Top', id === 'A' ? 'Rumble' : 'Gnar'],
        [2, 'Gullwing', 'Jungle', 'Vi'],
      ]) {
        const assignment = plan.getByRole('group', { name: 'Assignment ' + row })
        await assignment.getByRole('combobox', { name: 'Player' }).selectOption(player)
        await assignment.getByRole('combobox', { name: 'Role' }).selectOption(role)
        await assignment.getByRole('combobox', { name: 'Champion' }).fill(champion)
      }
    }
    await page.getByRole('button', { name: 'Compare plans' }).click()
    await page.getByRole('heading', { name: 'All plans are open.' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Reveal recorded draft' }).count(), 0)
    assert.ok(!responses.some((response) => response.endsWith('/api/blind')))
  } finally {
    try {
      await page?.close()
      await local?.close()
    } finally {
      if (oldData === undefined) delete process.env.STL_DATA_DIR
      else process.env.STL_DATA_DIR = oldData
      assert.equal(dirname(await realpath(directory)), temp)
      await rm(directory, { recursive: true, force: true })
    }
  }
})
