import { Writable } from 'node:stream';

import express from 'express';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createLogger } from './logger';

describe('createLogger', () => {
  it('keeps session cookies and credentials out of the request log', async () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const app = express();
    app.use(pinoHttp({ logger: createLogger({ level: 'info', pretty: false, destination }) }));
    app.get('/', (_req, res) => {
      res.cookie('vx_session', 'sealed-response-value').status(204).end();
    });

    await request(app)
      .get('/')
      .set('Cookie', 'vx_session=sealed-request-value')
      .set('Authorization', 'Bearer secret-token')
      .expect(204);

    const log = lines.join('');
    expect(log).toContain('request completed');
    expect(log).toContain('[redacted]');
    expect(log).not.toContain('sealed-request-value');
    expect(log).not.toContain('sealed-response-value');
    expect(log).not.toContain('secret-token');
  });
});
