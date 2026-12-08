import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const execute = promisify(execFile);

export class SourceError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

type Response = { status: number; headers: Record<string, string>; body: string };
const cooldown = new Map<string, number>();
let globalCooldown = 0;

export function parseResponse(stdout: string, stderr = ''): Response {
  const match = /^HTTP\/[^ ]+ (\d+)[^\r\n]*\r?\n([\s\S]*?)\r?\n\r?\n/.exec(stdout);
  if (!match) {
    const http = /\bHTTP (\d{3})\b/.exec(stderr);
    return { status: Number(http?.[1] ?? 0), headers: {}, body: '' };
  }
  const headers = Object.fromEntries(match[2].split(/\r?\n/).map(line => {
    const colon = line.indexOf(':');
    return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
  }));
  return { status: Number(match[1]), headers, body: stdout.slice(match[0].length) };
}

async function request<T>(endpoint: string, args: string[], resource: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = Math.max(cooldown.get(resource) ?? 0, globalCooldown) - Date.now();
    if (wait > 45_000) throw new SourceError('RATE_LIMIT_DEFERRED');
    if (wait > 0) await delay(wait);

    let response: Response;
    try {
      const { stdout } = await execute('gh', ['api', '--hostname', 'github.com', '--include', endpoint, ...args], {
        maxBuffer: 32 * 1024 * 1024, timeout: 45_000, windowsHide: true,
        env: { ...process.env, GH_DEBUG: '', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }
      });
      response = parseResponse(stdout);
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string; code?: string };
      if (failure.code === 'ENOENT') throw new SourceError('GH_NOT_FOUND');
      response = parseResponse(failure.stdout ?? '', failure.stderr);
    }
    const { status, headers, body } = response;
    const reset = Number(headers['x-ratelimit-reset']) * 1000 + 1000;
    if (headers['x-ratelimit-remaining'] === '0' && Number.isFinite(reset)) cooldown.set(resource, reset);
    const throttled = status === 429 || (status === 403 && (
      headers['retry-after'] || headers['x-ratelimit-remaining'] === '0' || /secondary rate limit|abuse detection/i.test(body)
    ));
    if (throttled && headers['retry-after']) {
      const retryAfter = headers['retry-after'];
      const until = /^\d+$/.test(retryAfter) ? Date.now() + Number(retryAfter) * 1000 : Date.parse(retryAfter);
      if (Number.isFinite(until)) globalCooldown = Math.max(globalCooldown, until);
    } else if (throttled && headers['x-ratelimit-remaining'] !== '0') {
      globalCooldown = Math.max(globalCooldown, Date.now() + 60_000);
    }

    if (status >= 200 && status < 300) {
      try {
        return { body: JSON.parse(body) as T, headers };
      } catch {
        throw new SourceError('INVALID_JSON');
      }
    }
    if (!(throttled || status === 0 || status === 408 || status >= 500) || attempt === 3) {
      if (throttled) throw new SourceError('RATE_LIMIT_DEFERRED');
      throw new SourceError(status ? `HTTP_${status}` : 'GH_TRANSPORT');
    }
    await delay(500 * 2 ** attempt + Math.floor(Math.random() * 250));
  }
  throw new SourceError('GH_TRANSPORT');
}

export function nextPage(link = '') {
  const value = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1];
  if (!value) return null;
  const url = new URL(value);
  if (url.origin !== 'https://api.github.com') throw new SourceError('UNEXPECTED_PAGE_HOST');
  return url.pathname.slice(1) + url.search;
}

export async function rest<T>(endpoint: string) {
  const { body, headers } = await request<T>(endpoint, [], endpoint.startsWith('search/') ? 'search' : 'core');
  return { body, next: nextPage(headers.link) };
}

export async function graphql<T>(query: string, variables: Record<string, string> = {}) {
  const args = Object.entries({ query, ...variables }).flatMap(([key, value]) => ['-f', `${key}=${value}`]);
  const { body } = await request<{ data?: T; errors?: { type?: string }[] }>('graphql', args, 'graphql');
  if (body.errors?.some(error => error.type === 'RATE_LIMITED')) throw new SourceError('RATE_LIMIT_DEFERRED');
  if (!body.data || body.errors?.length) throw new SourceError('GRAPHQL_ERROR');
  return body.data;
}
