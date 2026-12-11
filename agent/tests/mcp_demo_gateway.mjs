// Test-only private control pipe; HTTP serves exactly the existing governance app.
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../../mock-server/src/app.js'
import { readConfig } from '../../mock-server/src/config.js'
import { openStore } from '../../mock-server/src/store.js'

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })[Symbol.asyncIterator]()
const seed = JSON.parse((await input.next()).value)
if (process.argv.length !== 2 || Object.keys(seed).sort().join(',') !== 'digest,env,observer'
    || ![seed.digest, seed.observer].every(value => /^[0-9a-f]{64}$/.test(value))) {
  throw Error('Only test credentials are accepted. Database paths are prohibited.')
}
const config = readConfig(seed.env)
const folder = mkdtempSync(join(tmpdir(), 'agentshield-mcp-'))
const file = join(folder, 'fixture.sqlite')
const store = openStore(file, config)
const reader = new DatabaseSync(file, { readOnly: true })
let offset = 0
const app = await createApp(config, store, () => Date.now() + offset)
const counts = { proposals: 0, executions: 0 }
let drop = null
app.addHook('onSend', async (req, reply, payload) => {
  const operation = { '/api/requests': 'proposals', '/api/executions': 'executions' }[req.url]
  if (req.method === 'POST' && operation) {
    counts[operation]++
    if (drop === operation) {
      drop = null
      reply.raw.destroy()
    }
  }
  return payload
})
try {
  const owner = randomUUID()
  store.insertAgent.run(owner, 'MCP-TEST', 'Synthetic MCP', 'ACTIVE', seed.digest)
  store.insertAgent.run(randomUUID(), 'MCP-OBSERVER', 'Synthetic observer', 'ACTIVE', seed.observer)
  store.provisionDemo(owner, new Date().toISOString())
  const url = await app.listen({ host: '127.0.0.1', port: 0 })
  console.log(JSON.stringify({ url: url + '/api', owner }))
  for await (const command of input) {
    if (command === 'close') break
    if (command === 'expire') offset += 16 * 60 * 1000
    if (command === 'drop-proposal') drop = 'proposals'
    if (command === 'drop-execution') drop = 'executions'
    const effects = reader.prepare('SELECT request_id FROM sandbox_effects ORDER BY request_id').all()
    console.log(JSON.stringify({ ...counts, effects: effects.map(row => row.request_id) }))
  }
} finally {
  await app.close()
  reader.close()
  store.close()
  rmSync(folder, { recursive: true, force: true })
}
