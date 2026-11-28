// @env node
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Workspace } from '../../vitest/types'
import { Buffer } from 'node:buffer'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { TLSSocket } from 'node:tls'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { errorText } from '../../vitest/diagnostics'
import { previewCases } from '../parse'
import { CASE_ROUTE, caseEdits, caseId, MAX_BODY, previewInput } from '../schemas'
import { CaseConflict, CaseStore } from '../store'
import { casePage } from './page'
import { caseStyles } from './styles'

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

const localAddress = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const localHost = new Set(['127.0.0.1', 'localhost', '[::1]'])
const browserPath = fileURLToPath(new URL('./cases-browser.mjs', import.meta.url))

function originFor(request: IncomingMessage): string {
  const host = request.headers.host
  if (!localAddress.has(request.socket.remoteAddress ?? '') || !host || request.headers.forwarded || request.headers['x-forwarded-for'])
    throw new HttpError(403, 'The case page is available on loopback only.')

  const origin = `${request.socket instanceof TLSSocket
    ? 'https'
    : 'http'}://${host}`
  const url = URL.parse(origin)
  if (!url || !localHost.has(url.hostname) || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host))
    throw new HttpError(403, 'Use a loopback Host header.')
  return url.origin
}

function send(response: ServerResponse, status: number, body: string | Uint8Array, type = 'application/json; charset=utf-8'): void {
  response.writeHead(status, { 'Content-Type': type }).end(body)
}

function json(response: ServerResponse, value: unknown, status = 200): void {
  send(response, status, JSON.stringify(value))
}

function stream(response: ServerResponse, path: string, type: string): void {
  const body = createReadStream(path)
  body.once('open', () => {
    response.writeHead(200, { 'Content-Type': type })
    body.pipe(response)
  })
  body.once('error', () => {
    if (response.headersSent)
      response.destroy()
    else
      json(response, { error: 'File unavailable.' }, 404)
  })
  response.once('close', () => body.destroy())
}

async function requestBody(request: IncomingMessage): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json')
    throw new HttpError(415, 'Expected application/json.')
  if (Number(request.headers['content-length']) > MAX_BODY) {
    request.resume()
    throw new HttpError(413, 'The request is too large.')
  }

  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.from(chunk)
    bytes += buffer.length
    if (bytes > MAX_BODY) {
      request.resume()
      throw new HttpError(413, 'The request is too large.')
    }
    chunks.push(buffer)
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }
  catch {
    throw new HttpError(400, 'Invalid JSON request.')
  }
}

async function get(store: CaseStore, url: URL, response: ServerResponse): Promise<void> {
  const path = url.pathname
  if (path === CASE_ROUTE || path === `${CASE_ROUTE}/`) {
    response.setHeader('Content-Security-Policy', 'default-src \'none\'; script-src \'self\'; style-src \'self\'; connect-src \'self\'; base-uri \'none\'; frame-ancestors \'none\'')
    send(response, 200, casePage, 'text/html; charset=utf-8')
    return
  }

  if (path === `${CASE_ROUTE}/style.css`) {
    send(response, 200, caseStyles, 'text/css; charset=utf-8')
    return
  }
  if (path === `${CASE_ROUTE}/browser.mjs`) {
    stream(response, browserPath, 'text/javascript; charset=utf-8')
    return
  }
  if (path === `${CASE_ROUTE}/data`) {
    json(response, await store.view())
    return
  }
  if (path === `${CASE_ROUTE}/source`) {
    const id = caseId.safeParse(url.searchParams.get('id'))
    const kind = url.searchParams.get('kind')
    const body = id.success && (kind === 'test' || kind === 'module') && await store.source(id.data, kind)
    if (body) {
      send(response, 200, body, 'text/plain; charset=utf-8')
      return
    }
  }
  if (path.startsWith(`${CASE_ROUTE}/reports/`)) {
    const id = z.uuid().safeParse(path.slice(CASE_ROUTE.length + '/reports/'.length))
    const file = id.success && await store.reportPath(id.data)
    if (file) {
      response.setHeader('Content-Security-Policy', 'sandbox allow-scripts allow-same-origin; default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; frame-ancestors \'none\'')
      stream(response, file, 'text/html; charset=utf-8')
      return
    }
  }
  throw new HttpError(404, 'Case page resource not found.')
}

async function handle(store: CaseStore, request: IncomingMessage, response: ServerResponse): Promise<void> {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('X-Frame-Options', 'DENY')
  response.setHeader('Referrer-Policy', 'no-referrer')
  const origin = originFor(request)
  const url = URL.parse(request.url ?? '', origin)
  if (!url || url.origin !== origin)
    throw new HttpError(400, 'Invalid local URL.')

  if (request.method === 'GET') {
    await get(store, url, response)
    return
  }
  if (request.method !== 'POST')
    throw new HttpError(405, 'Expected GET or POST.')
  if (request.headers.origin !== origin)
    throw new HttpError(403, 'Writes require the same local Origin.')

  const body = await requestBody(request)
  if (url.pathname === `${CASE_ROUTE}/preview`) {
    json(response, {
      cases: previewCases(previewInput.parse(body).text),
    })
    return
  }
  if (url.pathname === `${CASE_ROUTE}/data`) {
    json(response, await store.save(caseEdits.parse(body)))
    return
  }
  throw new HttpError(404, 'Case page resource not found.')
}

export function caseMiddleware(workspace: Workspace): (request: IncomingMessage, response: ServerResponse, next: () => void) => void {
  const store = new CaseStore(workspace.root, workspace.config)
  return (request, response, next) => {
    const target = request.url?.split('?')[0]
    if (target !== CASE_ROUTE && !target?.startsWith(`${CASE_ROUTE}/`)) {
      next()
      return
    }

    void handle(store, request, response).catch((error: unknown) => {
      const status = error instanceof HttpError
        ? error.status
        : errorStatus(error)
      json(response, {
        error: errorText(error),
      }, status)
    })
  }
}

function errorStatus(error: unknown): number {
  if (error instanceof CaseConflict)
    return 409
  if (error instanceof z.ZodError)
    return 400
  return 500
}

export async function listenForCases(workspace: Workspace, port: number): Promise<{ url: string, close: () => void }> {
  const middleware = caseMiddleware(workspace)
  const server = createServer({ requestTimeout: 10_000 }, (request, response) => {
    middleware(request, response, () => json(response, { error: 'Case page resource not found.' }, 404))
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Could not open a local case page.')
  return {
    url: `http://127.0.0.1:${address.port}${CASE_ROUTE}`,
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
