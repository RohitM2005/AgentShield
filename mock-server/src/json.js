import { parseDocument } from 'yaml'
import { badRequest } from './errors.js'

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function validateUnicode(value) {
  if (typeof value === 'string' && !value.isWellFormed()) throw badRequest()
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (!key.isWellFormed()) throw badRequest()
      validateUnicode(item)
    }
  }
}

export function parseStrictJson(buffer) {
  try {
    const source = decoder.decode(buffer)
    const value = JSON.parse(source)
    // JSON.parse supplies the value. The second parser checks member uniqueness.
    const document = parseDocument(source, { schema: 'json', uniqueKeys: true })
    if (document.errors.length) throw badRequest()
    validateUnicode(value)
    return value
  } catch {
    throw badRequest()
  }
}
