import react from '@vitejs/plugin-react'
import { defineConfig, type Connect, type Plugin } from 'vite'
import type { IncomingMessage } from 'node:http'
import { UsageError } from './cli/fearless/args.ts'
import { compareWorkspace, listSeries, listTeams, loadBlindWorkspace, loadDraftSetup, loadExample, loadScoutReport, loadTeamContext, loadUpcomingCatalog } from './cli/fearless/workspace.ts'
import { readComparison, readSelection } from './cli/fearless/workspace-core.ts'
import { fictionalPages } from './cli/fearless/fictional-pages.ts'

async function jsonBody(request: IncomingMessage): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new UsageError('Expected an application/json request.')
  }
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk)
    bytes += buffer.length
    if (bytes > 16_384) {
      request.resume()
      throw new UsageError('The request is too large.')
    }
    chunks.push(buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new UsageError('The request contains invalid JSON.')
  }
}

function readTeamRequest(value: unknown): { teamId: string; before?: string } {
  const { teamId, before } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  if (typeof teamId !== 'string' || !/^[a-zA-Z0-9-]{1,40}$/.test(teamId)) throw new UsageError('Choose a valid team.')
  if (before === undefined) return { teamId }
  if (typeof before !== 'string' || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(before)) {
    throw new UsageError('Use a YYYY-MM-DD history cutoff.')
  }
  const cutoff = new Date(before)
  if (!Number.isFinite(cutoff.getTime()) || cutoff.toISOString().slice(0, 10) !== before.slice(0, 10)) {
    throw new UsageError('Use a valid history cutoff date.')
  }
  return { teamId, before: cutoff.toISOString() }
}

function readPatch(value: unknown): string | undefined {
  const { patch } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  if (patch === undefined) return undefined
  if (typeof patch !== 'string' || !/^[0-9.]{1,12}$/.test(patch)) throw new UsageError('Use a patch like 16.23.')
  return patch
}

const GET_VIEWS = ['/api/series', '/api/teams', '/api/example']
const POST_VIEWS = ['/api/setup', '/api/blind', '/api/recorded', '/api/workspace', '/api/team', '/api/champions', '/api/scouting']

function draftWorkspace(): Plugin {
  let activeRequests = 0
  const serveDraft: Connect.NextHandleFunction = (request, response, next) => {
    const view = request.url?.split('?')[0] ?? ''
    if (!GET_VIEWS.includes(view) && !POST_VIEWS.includes(view)) return next()

    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    const { origin, host, 'sec-fetch-site': fetchSite } = request.headers
    if (fetchSite === 'cross-site' || (origin && origin !== 'http://' + host && origin !== 'https://' + host)) {
      response.statusCode = 403
      response.end(JSON.stringify({ error: 'Open the draft workspace directly to use its API.' }))
      return
    }
    const method = GET_VIEWS.includes(view) ? 'GET' : 'POST'
    if (request.method !== method) {
      response.statusCode = 405
      response.setHeader('Allow', method)
      response.end(JSON.stringify({ error: 'Use ' + method + ' for this request.' }))
      return
    }

    const respond = async () => {
      if (view === '/api/series') return listSeries()
      if (view === '/api/teams') return listTeams()
      if (view === '/api/example') return loadExample()
      const body = await jsonBody(request)
      if (view === '/api/setup') return loadDraftSetup(readSelection(body))
      if (view === '/api/workspace') return loadBlindWorkspace(readSelection(body))
      if (view === '/api/team') {
        const { teamId, before } = readTeamRequest(body)
        return loadTeamContext(teamId, before)
      }
      if (view === '/api/champions') return loadUpcomingCatalog(readPatch(body))
      if (view === '/api/scouting') {
        const { opponentId, before, seriesId } = (body ?? {}) as Record<string, unknown>
        const query = readTeamRequest({ teamId: opponentId, before })
        if (!query.before || (seriesId !== undefined && (typeof seriesId !== 'string' || !/^[a-zA-Z0-9-]{1,40}$/.test(seriesId)))) {
          throw new UsageError('Choose a valid scouting timeframe.')
        }
        return loadScoutReport({ opponentId: query.teamId, before: query.before, seriesId })
      }
      return compareWorkspace(readComparison(body), view === '/api/blind')
    }
    if (activeRequests >= 4) {
      response.statusCode = 503
      response.setHeader('Retry-After', '1')
      response.end(JSON.stringify({ error: 'The draft server is busy. Try again shortly.' }))
      return
    }
    activeRequests++
    void respond().then(
      (data) => response.end(JSON.stringify(data, (_key, value) => value instanceof Map ? [...value] : value)),
      (error: unknown) => {
        if (error instanceof UsageError) {
          response.statusCode = 400
          response.end(JSON.stringify({ error: error.message }))
        } else {
          console.error('Draft workspace:', error)
          response.statusCode = 503
          response.end(JSON.stringify({ error: 'GRID data could not be loaded. Check STL_DATA_DIR and the local server log.' }))
        }
      },
    ).finally(() => { activeRequests-- })
  }

  return {
    name: 'draft-workspace',
    configureServer(server) {
      server.middlewares.use(serveDraft)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveDraft)
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), draftWorkspace(), ...(mode === 'pages' ? [fictionalPages()] : [])],
  server: {
    host: '127.0.0.1',
    cors: false,
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.aws/**', '**/.codex/**', '**/.agents/**', '**/local-data/**', '**/*.zst', '**/*.jsonl', '**/raw_data/**', '**/meta/**', '**/lol/**', '**/val/**', '**/val-ability-supplements/**', '**/KIRO-CHAT-HANDOFF-*.md', '**/grid_schema_verified.md', '**/cloud9_devpost_full_reference.md', '**/cloud9_gap_fill.md', '**/cloud9_rulings_and_2025.md'],
    },
  },
  preview: { host: '127.0.0.1', cors: false },
}))
