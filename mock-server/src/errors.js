export class HttpError extends Error {
  constructor(statusCode, code, message) {
    super(message)
    this.statusCode = statusCode
    this.code = code
  }
}

export const badRequest = () => new HttpError(400, 'INVALID_REQUEST', 'Request does not match the API contract')
export const unauthorized = () => new HttpError(401, 'UNAUTHORIZED', 'Missing or invalid credentials')
export const forbidden = () => new HttpError(403, 'FORBIDDEN', 'Access denied')
