import { badRequest } from './errors.js'

export function addContractRoute(app, operation, successStatus, authorize, run) {
  const queryNames = new Set(operation.parameters.filter(p => p.in === 'query').map(p => p.name))
  app.route({
    method: operation.method,
    url: operation.path.replace(/\{([^}]+)\}/g, ':$1'),
    onRequest: authorize,
    async handler(request, reply) {
      if (operation.validateBody && !operation.validateBody(request.body)) throw badRequest()
      if (Object.keys(request.query).some(key => !queryNames.has(key))) throw badRequest()
      const values = {}
      for (const { name, in: location, required, schema, validate } of operation.parameters) {
        const raw = (location === 'path' ? request.params : request.query)[name]
        if (raw === undefined && !required) {
          values[name] = schema.default
          continue
        }
        if (typeof raw !== 'string' || !raw.isWellFormed()) throw badRequest()
        const value = schema.type === 'integer' ? parseInteger(raw) : raw
        if (!validate(value)) throw badRequest()
        values[name] = value
      }
      const response = await run(request, values, reply)
      if (!operation.responses.get(successStatus)(response)) throw Error('Invalid response')
      return reply.code(successStatus).send(response)
    },
  })
}

function parseInteger(raw) {
  if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw badRequest()
  return Number(raw)
}
