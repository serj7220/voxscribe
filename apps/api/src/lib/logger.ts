import { type DestinationStream, type Logger, type LoggerOptions as PinoOptions, pino } from 'pino';

export interface LoggerOptions {
  level: string;
  /** Human-readable output for local development; JSON lines otherwise. */
  pretty: boolean;
  /** Tests capture the JSON lines; stdout otherwise. Ignored with `pretty`. */
  destination?: DestinationStream;
}

/**
 * pino-http logs the request and response headers. The session cookie is a bearer credential —
 * whoever copies it from a log is signed in as that user until it expires — so it never gets
 * there, nor would an `Authorization` header.
 */
const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
];

export function createLogger({ level, pretty, destination }: LoggerOptions): Logger {
  const options: PinoOptions = { level, redact: { paths: REDACT_PATHS, censor: '[redacted]' } };
  if (!pretty) {
    return destination ? pino(options, destination) : pino(options);
  }
  return pino({
    ...options,
    transport: {
      target: 'pino-pretty',
      options: { translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
    },
  });
}
