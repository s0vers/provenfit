/** A failure the caller caused and can read as is, with the HTTP status a route should answer with. */
export class UserFacing extends Error {
  readonly status: 400 | 404 | 409

  constructor(message: string, status: 400 | 404 | 409) {
    super(message)
    this.status = status
  }
}
