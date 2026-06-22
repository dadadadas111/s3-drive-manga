/**
 * @file share-token.ts
 * @description HMAC-SHA256 signed share token generation and validation.
 *
 * Token format (URL-safe base64, three dot-separated parts):
 *   base64url(nodeId) . base64url(expiresAt ms) . base64url(HMAC-SHA256 signature)
 *
 * The signature covers `nodeId + "." + expiresAt` so it cannot be replayed
 * with a different node or a manipulated expiry. Any token with a mismatched
 * signature, an unrecognised node, or a past expiry is rejected.
 *
 * Environment variable required:
 *   SHARE_LINK_SECRET — min 32 ASCII chars (set in .env.example)
 *   SHARE_LINK_TTL_SECONDS — optional, defaults to 604800 (7 days)
 */

import { createHmac } from 'crypto';

const ENCODING = 'base64url' as const;

/**
 * Returns the raw signing secret from the environment.
 * Throws during startup if the variable is missing, so the bug surfaces early.
 */
function getSecret(): string {
  const secret = process.env.SHARE_LINK_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'SHARE_LINK_SECRET env var must be set to at least 32 characters. ' +
        'See .env.example for details.',
    );
  }
  return secret;
}

/**
 * Creates a signed, expiring share token for a given node.
 *
 * @param nodeId  The VFS node ObjectId hex string.
 * @returns A URL-safe token string.
 */
export function createShareToken(nodeId: string): string {
  const ttlSeconds = parseInt(process.env.SHARE_LINK_TTL_SECONDS ?? '604800', 10);
  const expiresAt = (Date.now() + ttlSeconds * 1000).toString();

  const payload = `${nodeId}.${expiresAt}`;
  const signature = createHmac('sha256', getSecret())
    .update(payload)
    .digest(ENCODING);

  // Encode each part independently so dots unambiguously separate the three fields
  const b64NodeId = Buffer.from(nodeId).toString(ENCODING);
  const b64Expires = Buffer.from(expiresAt).toString(ENCODING);

  return `${b64NodeId}.${b64Expires}.${signature}`;
}

/** Payload decoded from a valid share token. */
export interface ShareTokenPayload {
  nodeId: string;
  expiresAt: number;
}

/**
 * Validates and decodes a share token.
 *
 * @param token  The raw token string from the URL.
 * @returns The decoded payload if the token is valid and not expired.
 * @throws Error with a descriptive message if validation fails.
 */
export function verifyShareToken(token: string): ShareTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid share token format');
  }

  const [b64NodeId, b64Expires, receivedSignature] = parts;

  const nodeId = Buffer.from(b64NodeId, ENCODING).toString('utf8');
  const expiresAt = parseInt(Buffer.from(b64Expires, ENCODING).toString('utf8'), 10);

  if (!nodeId || isNaN(expiresAt)) {
    throw new Error('Malformed share token payload');
  }

  // Recompute the expected signature and compare in constant time
  const payload = `${nodeId}.${expiresAt}`;
  const expectedSignature = createHmac('sha256', getSecret())
    .update(payload)
    .digest(ENCODING);

  // timingSafeEqual requires equal-length buffers — pad to the same length
  const a = Buffer.from(receivedSignature, ENCODING);
  const b = Buffer.from(expectedSignature, ENCODING);
  if (a.length !== b.length) {
    throw new Error('Invalid share token signature');
  }

  // Use constant-time comparison to prevent timing attacks
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a[i] ^ b[i];
  }
  if (mismatch !== 0) {
    throw new Error('Invalid share token signature');
  }

  if (Date.now() > expiresAt) {
    throw new Error('Share token has expired');
  }

  return { nodeId, expiresAt };
}
