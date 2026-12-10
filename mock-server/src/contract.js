import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { parse } from 'yaml'

const SPEC = new URL('../../docs/openapi.yaml', import.meta.url)

export function loadContract() {
  const spec = parse(readFileSync(SPEC, 'utf8'))
  if (spec.openapi !== '3.0.3' || spec.info.version !== '0.2.1') throw new Error('Unsupported API version')
  const ajv = new Ajv({
    strictSchema: false, coerceTypes: false, removeAdditional: false, useDefaults: false, ownProperties: true,
  })
  addFormats(ajv)
  ajv.addFormat('password', true)
  const schemaId = 'https://agentshield.local/mock/v0.2.1'
  ajv.addSchema({ $id: schemaId, components: { schemas: spec.components.schemas } })
  const compile = schema => ajv.compile({ ...schema, ...(schema.$ref && { $ref: schemaId + schema.$ref }) })
  const operations = new Map()

  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const request = operation.requestBody?.content?.['application/json']?.schema
      const responses = new Map()
      for (const [status, rawResponse] of Object.entries(operation.responses)) {
        const response = rawResponse.$ref
          ? spec.components.responses[rawResponse.$ref.split('/').at(-1)]
          : rawResponse
        const schema = response?.content?.['application/json']?.schema
        if (!schema) throw new Error('Missing response schema for ' + operation.operationId)
        responses.set(Number(status), compile(schema))
      }
      operations.set(operation.operationId, {
        method: method.toUpperCase(), path: '/api' + path,
        validateBody: request && compile(request), responses,
        parameters: (operation.parameters ?? []).map(raw => {
          const parameter = raw.$ref ? spec.components.parameters[raw.$ref.split('/').at(-1)] : raw
          return { ...parameter, validate: compile(parameter.schema) }
        }),
      })
    }
  }
  if (operations.size !== 13) throw new Error('Unexpected operation count')
  return operations
}
