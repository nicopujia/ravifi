/**
 * The single fetch call site of the client (`architecture/06-client-architecture.md` § Data layer).
 *
 * Two failure types, and the difference between them is load bearing:
 *
 * - {@link ApiError} — the server answered, and it said no. It carries the stable `code`, the
 *   per-field issue codes and the `details` a conflict code needs. Sentences are produced by
 *   `lib/messages.ts`; prose is never parsed out of a response.
 * - {@link NetworkError} — the request never got an answer: `fetch` rejected, or the browser is
 *   reporting no connection. "Cannot reach the server" must never be rendered as "the server said
 *   no", and neither may ever be rendered as a saved result
 *   (`functional/06-public-experience-and-pwa.md` § Connectivity and offline state).
 *
 * Every request is same-origin with `credentials: 'same-origin'`, and every mutating request
 * carries `X-Ravifi-Client: 1` (`architecture/10-security-and-privacy.md` § CSRF).
 */

import {
  API_ERROR_CODES,
  CLIENT_HEADER,
  CLIENT_HEADER_VALUE,
  type ApiErrorCode,
} from '@ravifi/shared';

/** Every JSON endpoint lives under this prefix (`architecture/04-api-contract.md`). */
const API_PREFIX = '/api';

export interface ApiErrorInit {
  status: number;
  code: ApiErrorCode;
  message: string;
  fields?: Record<string, string>;
  details?: Record<string, unknown>;
}

/** A response the server produced deliberately: it understood the request and refused it. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields?: Record<string, string>;
  readonly details?: Record<string, unknown>;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    if (init.fields) this.fields = init.fields;
    if (init.details) this.details = init.details;
  }
}

/** No answer at all: `fetch` rejected, or the browser reports it is offline. */
export class NetworkError extends Error {
  constructor(message = 'Could not reach the server.', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'NetworkError';
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isNetworkError(error: unknown): error is NetworkError {
  return error instanceof NetworkError;
}

/* ------------------------------------------------------------------ *
 * Network-failure notifications
 *
 * `lib/connectivity.tsx` subscribes to this so the offline surface reacts to a real failed
 * request, not only to the `offline` event, which several platforms fire late or not at all.
 * ------------------------------------------------------------------ */

type NetworkErrorListener = (error: NetworkError) => void;

const networkErrorListeners = new Set<NetworkErrorListener>();

export function subscribeToNetworkErrors(listener: NetworkErrorListener): () => void {
  networkErrorListeners.add(listener);
  return () => {
    networkErrorListeners.delete(listener);
  };
}

function reportNetworkError(error: NetworkError): NetworkError {
  for (const listener of [...networkErrorListeners]) listener(error);
  return error;
}

/* ------------------------------------------------------------------ *
 * Paths
 * ------------------------------------------------------------------ */

/**
 * Resolves a caller path to a same-origin API path.
 *
 * Both `'/session'` and `'/api/session'` are accepted, because callers spread across features
 * should never be able to produce a 404 by disagreeing about the prefix. An absolute URL is a
 * programming error: this client is same-origin only.
 */
export function resolveApiPath(path: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) {
    throw new Error(`api: only same-origin paths are allowed, received "${path}"`);
  }
  const rooted = path.startsWith('/') ? path : `/${path}`;
  if (rooted === API_PREFIX || rooted.startsWith(`${API_PREFIX}/`)) return rooted;
  return `${API_PREFIX}${rooted}`;
}

/* ------------------------------------------------------------------ *
 * Error envelope parsing
 * ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && (API_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * The status-to-code fallback for a response that is not the documented envelope — a proxy error
 * page, an HTML 502, a body that never arrived. The code stays honest about what is known: the
 * status.
 */
export function codeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'validation_failed';
    case 401:
      return 'unauthenticated';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 413:
      return 'payload_too_large';
    case 429:
      return 'rate_limited';
    default:
      return 'internal_error';
  }
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') result[key] = entry;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

async function readBody(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    if (text.trim() === '') return undefined;
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Turns a non-2xx `Response` into an {@link ApiError}. Exported so the parsing can be tested
 * against a constructed `Response` without a network.
 */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  const body = await readBody(response);
  const envelope = isRecord(body) && isRecord(body['error']) ? body['error'] : undefined;

  const rawCode = envelope?.['code'];
  const code = isApiErrorCode(rawCode) ? rawCode : codeForStatus(response.status);

  const rawMessage = envelope?.['message'];
  const message =
    typeof rawMessage === 'string' && rawMessage.trim() !== ''
      ? rawMessage
      : `The server responded with status ${String(response.status)}.`;

  const fields = stringRecord(envelope?.['fields']);
  const rawDetails = envelope?.['details'];
  const details = isRecord(rawDetails) ? rawDetails : undefined;

  return new ApiError({
    status: response.status,
    code,
    message,
    ...(fields ? { fields } : {}),
    ...(details ? { details } : {}),
  });
}

/* ------------------------------------------------------------------ *
 * Requests
 * ------------------------------------------------------------------ */

function browserIsOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

async function send(path: string, init: RequestInit, mutating: boolean): Promise<Response> {
  if (browserIsOffline()) {
    throw reportNetworkError(new NetworkError('The browser reports no network connection.'));
  }

  const headers = new Headers(init.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');
  if (mutating) headers.set(CLIENT_HEADER, CLIENT_HEADER_VALUE);

  let response: Response;
  try {
    response = await fetch(resolveApiPath(path), {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  } catch (error) {
    // An aborted request is the caller's own decision, not a connectivity fact.
    if (isAbort(error)) throw error;
    throw reportNetworkError(new NetworkError(undefined, { cause: error }));
  }

  if (!response.ok) throw await errorFromResponse(response);
  return response;
}

const EMPTY_STATUSES = new Set([204, 205]);

async function readJson<T>(response: Response): Promise<T> {
  if (EMPTY_STATUSES.has(response.status)) return undefined as T;
  const text = await response.text();
  if (text.trim() === '') return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    // A 2xx that is not JSON is a server defect; it is still "the server answered".
    throw new ApiError({
      status: response.status,
      code: 'internal_error',
      message: 'The server sent a response this app could not read.',
    });
  }
}

function jsonInit(method: string, body: unknown): RequestInit {
  if (body === undefined) return { method };
  return {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  };
}

/**
 * Reads the download filename from `Content-Disposition`, preferring the RFC 5987 form.
 * Returns `null` when the header carries no usable name.
 */
export function filenameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;

  const extended = /filename\*\s*=\s*([^;]+)/i.exec(header);
  if (extended?.[1]) {
    const value = extended[1].trim();
    const encoded = /^[^']*'[^']*'(.*)$/.exec(value);
    const raw = encoded?.[1] ?? value;
    try {
      const decoded = decodeURIComponent(raw).trim();
      if (decoded !== '') return decoded;
    } catch {
      /* fall through to the plain form */
    }
  }

  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header);
  const candidate = (plain?.[2] ?? plain?.[1] ?? '').trim();
  return candidate === '' ? null : candidate;
}

export interface DownloadedBlob {
  blob: Blob;
  filename: string;
}

export const api = {
  async get<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await send(path, { ...init, method: 'GET' }, false);
    return readJson<T>(response);
  },

  async post<T>(path: string, body?: unknown): Promise<T> {
    const response = await send(path, jsonInit('POST', body), true);
    return readJson<T>(response);
  },

  async put<T>(path: string, body?: unknown): Promise<T> {
    const response = await send(path, jsonInit('PUT', body), true);
    return readJson<T>(response);
  },

  async patch<T>(path: string, body?: unknown): Promise<T> {
    const response = await send(path, jsonInit('PATCH', body), true);
    return readJson<T>(response);
  },

  async del(path: string): Promise<void> {
    await send(path, { method: 'DELETE' }, true);
  },

  /** Multipart create: the browser sets the boundary, so no `Content-Type` is written here. */
  async postForm<T>(path: string, form: FormData): Promise<T> {
    const response = await send(path, { method: 'POST', body: form }, true);
    return readJson<T>(response);
  },

  async patchForm<T>(path: string, form: FormData): Promise<T> {
    const response = await send(path, { method: 'PATCH', body: form }, true);
    return readJson<T>(response);
  },

  /** Binary download (the ZIP export), with the server's `Content-Disposition` filename. */
  async blob(path: string): Promise<DownloadedBlob> {
    const response = await send(path, { method: 'GET', headers: { accept: '*/*' } }, false);
    const blob = await response.blob();
    const filename =
      filenameFromContentDisposition(response.headers.get('content-disposition')) ?? 'download';
    return { blob, filename };
  },
};
