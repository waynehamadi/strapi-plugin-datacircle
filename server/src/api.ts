// Calls to Datacircle's open API, which needs no key.
// Each answer is kept a few minutes (keepSeconds), so a page many people open
// makes one call, and the site stays under the API's 60 calls a minute.

export const NAME = '@datacircle/strapi-plugin';
export const VERSION = '0.1.0';

// All the answers kept, at most, in bytes. The oldest goes first.
const MAX_BYTES = 20 * 1024 * 1024;

export class DatacircleError extends Error {
  /** The API's status: 400 or 404 for a call it refused, 429 when the site called too often, 0 when it gave no answer. */
  status: number;
  url: string;
  /** What else the API said, like the slugs it knows. */
  details: Record<string, unknown>;
  /** Seconds the API asks to wait, after a 429. */
  retryAfter?: number;

  constructor(message: string, status: number, url: string, details: Record<string, unknown> = {}, retryAfter?: number) {
    super(message);
    this.name = 'DatacircleError';
    this.status = status;
    this.url = url;
    this.details = details;
    this.retryAfter = retryAfter;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchText(url: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': `${NAME}/${VERSION}` },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e: any) {
      if (attempt < 2) {
        await sleep(1000);
        continue;
      }
      throw new DatacircleError(`Datacircle's API did not answer: ${e?.cause?.message ?? e?.message}`, 0, url);
    }
    if (res.status >= 500 && attempt < 2) {
      await res.body?.cancel();
      await sleep(1000);
      continue;
    }
    const body = await res.text();
    if (res.ok) return body;
    let json: any;
    try {
      json = JSON.parse(body);
    } catch {
      json = undefined;
    }
    const { error, ...details } = json && typeof json === 'object' ? json : ({} as any);
    const wait = Number(res.headers.get('retry-after'));
    throw new DatacircleError(
      typeof error === 'string' ? error : `Datacircle's API answered ${res.status}`,
      res.status,
      url,
      details,
      wait > 0 ? wait : undefined
    );
  }
}

export function client(keepSeconds: () => number) {
  const kept = new Map<string, { at: number; text: string }>();
  const pending = new Map<string, Promise<string>>();
  let bytes = 0;

  function keep(url: string, text: string) {
    const old = kept.get(url);
    if (old) {
      bytes -= old.text.length;
      kept.delete(url);
    }
    kept.set(url, { at: Date.now(), text });
    bytes += text.length;
    for (const [key, hit] of kept) {
      if (bytes <= MAX_BYTES) break;
      kept.delete(key);
      bytes -= hit.text.length;
    }
  }

  // GET url, from what was kept when it is fresh. Each call gets its own copy.
  async function get(url: string): Promise<any> {
    const ms = keepSeconds() * 1000;
    const hit = kept.get(url);
    let text: string;
    if (hit && Date.now() - hit.at < ms) {
      text = hit.text;
    } else {
      let answer = pending.get(url);
      if (!answer) {
        answer = fetchText(url);
        pending.set(url, answer);
        answer.then(
          (t) => {
            pending.delete(url);
            if (ms > 0) keep(url, t);
          },
          () => pending.delete(url)
        );
      }
      text = await answer;
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new DatacircleError(`Datacircle's API answered something other than JSON`, 0, url);
    }
  }

  return {
    get,
    clear() {
      kept.clear();
      bytes = 0;
    },
  };
}
