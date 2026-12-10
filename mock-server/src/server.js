import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { readConfig } from './config.js'
import { openStore } from './store.js'

let store
let app
try {
  const config = readConfig()
  const directory = new URL('../.local/', import.meta.url)
  mkdirSync(directory, { recursive: true })
  store = openStore(fileURLToPath(new URL('mock.sqlite', directory)), config)
  app = await createApp(config, store)
  app.addHook('onClose', async () => store.close())
  const address = await app.listen({ host: config.host, port: config.port })
  console.log('AgentShield mock server listening on ' + address + '/api')
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close())
} catch {
  // Exceptions can carry request or configuration details. Print a fixed startup diagnostic.
  if (app) await app.close()
  else store?.close()
  console.error('Mock startup failed. Check local configuration, port 8081 and the database directory.')
  process.exitCode = 1
}
