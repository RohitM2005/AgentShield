// Standalone disposable loopback gateway for approved remote MCP demonstrations.
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../mock-server/src/app.js'
import { readConfig } from '../mock-server/src/config.js'
import { openStore } from '../mock-server/src/store.js'

let folder, store, app
let shutdownPromise

function shutdown() {
  shutdownPromise ??= (async () => {
    try { await app?.close() } finally {
      try { store?.close() } finally {
        if (folder) rmSync(folder, { recursive: true, force: true })
      }
    }
  })()
  return shutdownPromise
}

async function stop() {
  process.stdin.pause()
  try {
    await shutdown()
  } catch {
    console.error('Disposable gateway cleanup failed.')
    process.exitCode = 1
  }
}

try {
  const port = process.env.DEMO_GATEWAY_PORT ?? '8871'
  const provider = { 8871: 'ChatGPT', 8872: 'Claude' }[port]
  if (port !== '8871' && port !== '8872') throw new Error()
  const agentKey = process.env.DEMO_AGENT_API_KEY ?? ''
  const proofKey = process.env.DEMO_GATEWAY_PROOF_KEY ?? ''
  if (!/^[A-Za-z0-9_-]{43}$/.test(agentKey) || !/^[0-9a-f]{64}$/.test(proofKey)) throw new Error()

  const config = readConfig({
    MOCK_JWT_SECRET: process.env.MOCK_JWT_SECRET,
    MOCK_ADMIN_PASSWORD: process.env.MOCK_ADMIN_PASSWORD,
    MOCK_APPROVER_PASSWORD: process.env.MOCK_APPROVER_PASSWORD,
  })
  folder = mkdtempSync(join(tmpdir(), 'agentshield-remote-demo-'))
  store = openStore(join(folder, 'disposable.sqlite'), config)
  const agentId = randomUUID()
  const agentCode = `AGENT-${provider.toUpperCase()}-${agentId.slice(0, 8)}`
  const digest = createHash('sha256').update(agentKey).digest('hex')
  store.insertAgent.run(agentId, agentCode, `AgentShield ${provider} Demo Agent`, 'ACTIVE', digest)
  store.provisionDemo(agentId, new Date().toISOString())

  app = await createApp(config, store)
  app.get('/_disposable_identity', async (request, reply) => {
    const nonce = request.headers['x-agentshield-challenge']
    reply.header('Cache-Control', 'no-store')
    if (typeof nonce !== 'string' || !/^[0-9a-f]{64}$/.test(nonce)) return reply.code(400).send()
    const proof = createHmac('sha256', Buffer.from(proofKey, 'hex'))
      .update(`agentshield-disposable-v1:${port}:${nonce}:${agentKey}`).digest('hex')
    return reply.header('X-AgentShield-Proof', proof).code(204).send()
  })
  const url = await app.listen({ host: '127.0.0.1', port: Number(port) })
  console.log(`Disposable ${provider} gateway ready at ${url}/api`)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  if (!process.stdin.isTTY) {
    process.stdin.once('end', stop)
    process.stdin.resume()
  }
} catch {
  console.error('Disposable gateway startup failed. Check private credentials, port and temporary storage.')
  process.exitCode = 1
  await stop()
}
