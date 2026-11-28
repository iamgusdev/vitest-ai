import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { ReportLink } from './types'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { peerDependencies } from '../../package.json'
import { MAX_REPORTS } from './constants'
import { errorText } from './diagnostics'

const uiVersion = peerDependencies['@vitest/ui']

async function hasMatchingUI(root: string): Promise<boolean> {
  try {
    const path = createRequire(join(root, 'package.json')).resolve('@vitest/ui/package.json')
    const manifest: unknown = JSON.parse(await readFile(path, 'utf8'))
    return typeof manifest === 'object' && manifest !== null && 'version' in manifest && manifest.version === uiVersion
  }
  catch {
    return false
  }
}

export class Reports {
  #server?: Server
  #port?: number
  #paths = new Map<string, string>()

  async allocate(root: string): Promise<{ ok: true, directory: string } | { ok: false, message: string }> {
    if (!await hasMatchingUI(root))
      return { ok: false, message: `Install @vitest/ui@${uiVersion} in this workspace to generate HTML reports.` }

    try {
      return { ok: true, directory: await mkdtemp(join(tmpdir(), 'vitest-ai-')) }
    }
    catch (error) {
      return {
        ok: false,
        message: errorText(error),
      }
    }
  }

  async publish(directory: string): Promise<ReportLink | undefined> {
    const path = join(directory, 'index.html')
    if (!(await stat(path).catch(() => undefined))?.isFile())
      return

    if (!this.#server) {
      const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, (request, response) => this.#serve(request, response))
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string')
        throw new Error('Could not get the local report server address.')

      this.#port = address.port
      this.#server = server
      server.unref()
    }

    const route = `/${randomUUID()}/index.html`
    this.#paths.set(route, path)
    if (this.#paths.size > MAX_REPORTS) {
      const oldest = this.#paths.keys().next().value
      if (oldest) {
        const obsoletePath = this.#paths.get(oldest)
        this.#paths.delete(oldest)
        if (obsoletePath)
          await this.discard(dirname(obsoletePath))
      }
    }

    return { url: `http://127.0.0.1:${this.#port}${route}`, path }
  }

  async discard(directory: string): Promise<void> {
    await rm(directory, { recursive: true, force: true })
  }

  async close(): Promise<void> {
    this.#server?.close()
    this.#server?.closeAllConnections()
    const paths = [
      ...this.#paths.values(),
    ]
    this.#paths.clear()
    await Promise.all(paths.map(path => this.discard(dirname(path))))
  }

  #serve(request: IncomingMessage, response: ServerResponse): void {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('X-Frame-Options', 'DENY')
    const path = request.url && this.#paths.get(request.url)
    if (request.headers.host !== `127.0.0.1:${this.#port}` || !path) {
      response.writeHead(404).end()
      return
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }

    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (request.method === 'HEAD') {
      response.writeHead(200).end()
      return
    }

    const file = createReadStream(path)
    response.once('close', () => file.destroy())
    file.once('error', () => {
      if (!response.headersSent)
        response.writeHead(404)
      response.end()
    })
    file.pipe(response)
  }
}
