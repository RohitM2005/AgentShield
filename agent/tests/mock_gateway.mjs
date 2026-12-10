// Test-only listener. Its store, users and agent exist only in this process.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createApp } from '../../mock-server/src/app.js'
import { readConfig } from '../../mock-server/src/config.js'
import { openStore } from '../../mock-server/src/store.js'

const { digest, env } = JSON.parse(readFileSync(0, 'utf8'))
const config = readConfig(env)
const store = openStore(':memory:', config)
const agentId = randomUUID()
store.insertAgent.run(agentId, 'M5-SYNTHETIC', 'M5 Synthetic Operations', 'ACTIVE', digest)
store.provisionDemo(agentId, new Date().toISOString())
const app = await createApp(config, store)
const url = await app.listen({ host: '127.0.0.1', port: 0 })
console.log(url + '/api')
