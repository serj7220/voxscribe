import type { JobEvent } from '@voxscribe/shared';
import { vi } from 'vitest';

/** Just enough of XMLHttpRequest: a test drives the upload progress and the response by hand. */
export class FakeXhr extends EventTarget {
  static instances: FakeXhr[] = [];

  readonly upload = new EventTarget();
  readonly open = vi.fn();
  readonly send = vi.fn();
  readonly abort = vi.fn(() => {
    this.dispatchEvent(new Event('abort'));
  });
  status = 0;
  responseText = '';
  private responseHeaders: Record<string, string> = {};

  constructor() {
    super();
    FakeXhr.instances.push(this);
  }

  static last(): FakeXhr {
    const xhr = FakeXhr.instances.at(-1);
    if (!xhr) {
      throw new Error('no XMLHttpRequest was created');
    }
    return xhr;
  }

  progress(loaded: number, total: number) {
    this.upload.dispatchEvent(
      Object.assign(new Event('progress'), { lengthComputable: true, loaded, total }),
    );
  }

  getResponseHeader(name: string): string | null {
    return this.responseHeaders[name.toLowerCase()] ?? null;
  }

  respond(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.responseHeaders = Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
    );
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    this.dispatchEvent(new Event('load'));
  }
}

/** An EventSource the test feeds with job events. */
export class FakeEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readyState = FakeEventSource.OPEN;
  readonly close = vi.fn(() => {
    this.readyState = FakeEventSource.CLOSED;
  });

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
  }

  static last(): FakeEventSource {
    const source = FakeEventSource.instances.at(-1);
    if (!source) {
      throw new Error('no EventSource was opened');
    }
    return source;
  }

  emit(event: JobEvent | string) {
    const data = typeof event === 'string' ? event : JSON.stringify(event);
    this.dispatchEvent(new MessageEvent('message', { data }));
  }

  /** The server refused the stream (e.g. 404): EventSource gives up and reports an error. */
  refuse() {
    this.readyState = FakeEventSource.CLOSED;
    this.dispatchEvent(new Event('error'));
  }
}

/** Installs both fakes for one test (`unstubGlobals` in the Vitest config removes them). */
export function installNetworkFakes() {
  FakeXhr.instances = [];
  FakeEventSource.instances = [];
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  vi.stubGlobal('EventSource', FakeEventSource);
}
