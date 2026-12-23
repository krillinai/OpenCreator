import { isPublicErrorFacts, publicErrorKindForCode, sanitizePublicErrorFacts, type PublicErrorFacts } from '@opencreator/protocol';

const ERROR_KINDS: Record<string, PublicErrorFacts['kind']> = {
  auth_required: 'unauthorized',
  services_not_ready: 'configuration',
  ERR_FS_FILE_TOO_LARGE: 'storage',
  EFBIG: 'storage',
  ENOTFOUND: 'dns',
  EAI_AGAIN: 'dns',
  ECONNREFUSED: 'connection-refused',
  ECONNRESET: 'connection-reset',
  EPIPE: 'connection-reset',
  UND_ERR_SOCKET: 'connection-reset',
  ETIMEDOUT: 'timeout',
  UND_ERR_CONNECT_TIMEOUT: 'timeout',
  UND_ERR_HEADERS_TIMEOUT: 'timeout',
  UND_ERR_BODY_TIMEOUT: 'timeout',
  CERT_HAS_EXPIRED: 'tls',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'tls',
  SELF_SIGNED_CERT_IN_CHAIN: 'tls',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'tls',
  ERR_TLS_CERT_ALTNAME_INVALID: 'tls',
  ERR_TLS_SOCKET_DISCONNECTED: 'tls'
};

const TRANSPORT_ERROR_KINDS = new Set<PublicErrorFacts['kind']>([
  'dns',
  'connection-refused',
  'connection-reset',
  'timeout',
  'tls'
]);

const SSL_ERROR_CODE = /^ERR_SSL_[A-Z0-9_]{1,48}$/;

export function transportErrorKind(code: string): PublicErrorFacts['kind'] | undefined {
  const known = ERROR_KINDS[code];
  if (known !== undefined && TRANSPORT_ERROR_KINDS.has(known)) return known;
  if (SSL_ERROR_CODE.test(code)) return 'tls';
  return undefined;
}

export function publicFactsFromFailure(
  error: unknown,
  provider?: string,
  options: { timedOut?: boolean } = {}
): PublicErrorFacts {
  const supplied = findPublicFacts(error);
  if (supplied !== undefined) return supplied;
  const code = findKnownErrorCode(error);
  const kind = options.timedOut
    ? 'timeout'
    : code === undefined
      ? publicErrorKindForCode(errorCode(error) ?? '') ?? 'unknown'
      : ERROR_KINDS[code] ?? transportErrorKind(code) ?? 'unknown';
  return {
    kind,
    ...(provider === undefined ? {} : { provider }),
    ...(code === undefined ? {} : { upstreamCode: code })
  };
}

function errorCode(error: unknown): string | undefined {
  return error !== null && typeof error === 'object'
    && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : undefined;
}

function findPublicFacts(error: unknown): PublicErrorFacts | undefined {
  let current = error;
  const seen = new Set<unknown>();
  for (let depth = 0; depth < 4 && current !== null && typeof current === 'object'; depth += 1) {
    if (seen.has(current)) break;
    seen.add(current);
    const facts = (current as { publicFacts?: unknown }).publicFacts;
    if (facts !== null && typeof facts === 'object') {
      const sanitized = sanitizePublicErrorFacts(facts as PublicErrorFacts);
      if (isPublicErrorFacts(sanitized)) return sanitized;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export function publicFactsFromHttpResponse(
  status: number,
  provider?: string,
  upstreamCode?: string
): PublicErrorFacts {
  const kind: PublicErrorFacts['kind'] = status === 429
    ? 'rate-limited'
    : status === 401 || status === 403
      ? 'unauthorized'
      : status >= 500
        ? 'unavailable'
        : 'http-rejected';
  return {
    kind,
    httpStatus: status,
    ...(provider === undefined ? {} : { provider }),
    ...(upstreamCode === undefined ? {} : { upstreamCode })
  };
}

function findKnownErrorCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  const inspect = (current: unknown, depth: number): string | undefined => {
    if (depth >= 4 || current === null || typeof current !== 'object' || seen.has(current)) return undefined;
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && (ERROR_KINDS[code] !== undefined || SSL_ERROR_CODE.test(code))) return code;
    const fromCause = inspect((current as { cause?: unknown }).cause, depth + 1);
    if (fromCause !== undefined) return fromCause;
    const nested = (current as { errors?: unknown }).errors;
    if (Array.isArray(nested)) {
      for (const item of nested.slice(0, 4)) {
        const fromItem = inspect(item, depth + 1);
        if (fromItem !== undefined) return fromItem;
      }
    }
    return undefined;
  };
  return inspect(error, 0);
}
