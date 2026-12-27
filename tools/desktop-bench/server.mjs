import { createServer, request } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { readFile } from 'node:fs/promises'

export async function startProxy({ probePath, port, upstreamPort, tls, route }) {
  let received = []
  let command = 'idle'
  let waiting = []
  let launch
  const probe = await readFile(probePath, 'utf8')
  const handle = async (incoming, response) => {
    if (route?.(incoming, response)) return
    if (incoming.url === '/_bench/probe.js') {
      response.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-store' })
      response.end(probe.replaceAll('__BENCH_EXPECT_AUTHENTICATED__', JSON.stringify(launch?.expectAuthenticated === true))
        .replaceAll('__BENCH_REPORT_SIGN_IN__', JSON.stringify(launch?.reportSignIn === true)))
    } else if (incoming.url === '/_bench/events') {
      try {
        const chunks = []
        for await (const chunk of incoming) chunks.push(chunk)
        received.push(JSON.parse(Buffer.concat(chunks).toString()))
        response.writeHead(204).end()
      } catch (error) {
        received.push({ kind: 'error', message: error.message, stack: error.stack })
        response.writeHead(400).end()
      }
    } else if (incoming.url === '/_bench/command') {
      if (command !== 'idle') {
        response.writeHead(200, { 'cache-control': 'no-store' }).end(command)
        command = 'idle'
      } else if (!response.closed && !response.destroyed) {
        waiting.push(response)
        response.once('close', () => { waiting = waiting.filter((pending) => pending !== response) })
      }
    } else {
      const failUpstream = (error) => {
        const method = incoming.method
        const path = incoming.url.split('?')[0]
        received.push({ kind: 'error', method, path, message: `Upstream ${method} ${path} failed: ${error.message}`, stack: error.stack })
        if (response.headersSent) response.destroy()
        else response.writeHead(502).end()
      }
      // No pooled upstream socket: the web server closes an idle one at its 5 s keep-alive timeout, and a
      // request written onto it at that moment fails with "socket hang up", which Node never retries for a POST.
      const proxy = request({ host: '127.0.0.1', port: upstreamPort, path: incoming.url, method: incoming.method, agent: false,
        headers: { ...incoming.headers, host: tls ? incoming.headers.host : `127.0.0.1:${port}`, 'accept-encoding': 'identity', ...(tls ? { 'x-forwarded-proto': 'https' } : {}) } }, (upstream) => {
        upstream.on('error', failUpstream)
        const headers = { ...upstream.headers }
        delete headers['content-length']
        delete headers['transfer-encoding']
        route?.observe?.(incoming, upstream)
        if (headers['content-type']?.includes('text/html')) {
          const chunks = []
          upstream.on('data', (chunk) => chunks.push(chunk))
          upstream.on('end', () => {
            const nonce = /'nonce-([^']+)'/.exec(String(headers['content-security-policy']))?.[1]
            if (!nonce) {
              received.push({ kind: 'error', message: 'Expected the hermetic page CSP nonce' })
              response.writeHead(502).end()
              return
            }
            const html = Buffer.concat(chunks).toString().replace('<head>', `<head><script nonce="${nonce}" src="/_bench/probe.js"></script>`)
            response.writeHead(upstream.statusCode, headers).end(html)
          })
        } else {
          response.writeHead(upstream.statusCode, headers)
          upstream.pipe(response)
        }
      })
      proxy.on('error', failUpstream)
      incoming.pipe(proxy)
    }
  }
  const hosts = tls ? ['127.0.0.1', '::1'] : ['127.0.0.1']
  const servers = hosts.map(() => tls ? createSecureServer(tls, handle) : createServer(handle))
  const stop = async () => {
    for (const server of servers) server.closeAllConnections()
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))))
  }
  try {
    for (const [index, server] of servers.entries()) {
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, hosts[index], resolve) })
    }
  } catch (error) {
    await stop()
    throw error
  }
  return {
    reset(settings) { launch = settings; received = []; command = 'idle'; for (const response of waiting) response.destroy(); waiting = [] },
    send(value) {
      waiting = waiting.filter((pending) => !pending.closed && !pending.destroyed)
      if (waiting.length > 1) throw new Error('More than one acceptance page is polling')
      if (waiting.length) { waiting.shift().writeHead(200, { 'cache-control': 'no-store' }).end(value) }
      else command = value
    },
    events() { return received.slice() },
    read(kind) {
      const failure = received.find((entry) => entry.kind === 'error')
      if (failure) throw new Error([failure.message, failure.stack].filter(Boolean).join('\n'))
      return received.find((entry) => entry.kind === kind)
    },
    stop,
  }
}
