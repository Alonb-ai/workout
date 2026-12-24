export type SpotifyErrorKind =
  | 'signed-out'
  | 'cancelled'
  | 'offline'
  | 'no-device'
  | 'premium'
  | 'not-allowed'
  | 'rate-limited'
  | 'failed';

/** `message` is Hebrew and ready to show. */
export class SpotifyError extends Error {
  constructor(
    readonly kind: SpotifyErrorKind,
    message: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'SpotifyError';
  }
}
