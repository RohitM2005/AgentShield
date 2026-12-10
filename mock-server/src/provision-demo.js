import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readConfig } from './config.js'
import { openStore } from './store.js'

const [id, ...extra] = process.argv.slice(2)
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const database = fileURLToPath(new URL('../.local/mock.sqlite', import.meta.url))
let store
try {
  if (!uuid.test(id ?? '') || extra.length) throw new Error('Usage: npm.cmd run provision-demo -- AGENT_UUID')
  if (!existsSync(database)) throw new Error('Start the mock server and register a synthetic agent first')
  store = openStore(database, readConfig())
  const added = store.provisionDemo(id.toLowerCase(), new Date().toISOString())
  console.log('Synthetic demo permissions added: ' + added)
} catch (error) {
  const expected = [
    'Usage: npm.cmd run provision-demo -- AGENT_UUID',
    'Start the mock server and register a synthetic agent first',
    'Select an existing ACTIVE agent UUID',
    'A different agent already owns the demo grants',
  ]
  console.error(expected.includes(error.message) ? error.message : 'Demo provisioning failed. Check the local configuration and database.')
  process.exitCode = 1
} finally {
  store?.close()
}
