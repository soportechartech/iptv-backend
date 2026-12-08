export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
export const badRequest = (msg, code = 'bad_request') => new HttpError(400, code, msg);
export const notFound = (msg = 'No encontrado', code = 'not_found') => new HttpError(404, code, msg);
export const forbidden = (msg = 'Sin permiso', code = 'forbidden') => new HttpError(403, code, msg);
