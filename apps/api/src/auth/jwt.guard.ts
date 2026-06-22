/**
 * @file jwt.guard.ts
 * @description NestJS guard that extracts and decodes a Bearer JWT from the
 * Authorization header and attaches the payload to request.user.
 *
 * STUB: This guard decodes the token payload but does NOT verify the signature.
 * In production, replace the manual decode with `@nestjs/jwt` JwtService.verify()
 * or a Passport JWT strategy so forged tokens are rejected.
 *
 * The user shape placed on request.user:
 *   { sub: string; email?: string; iat: number; exp: number }
 */

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';

/** Minimal shape of the decoded JWT payload expected by this API. */
export interface JwtPayload {
  /** Subject — the user's unique ID. */
  sub: string;
  /** Optional email claim. */
  email?: string;
  /** Issued-at timestamp (Unix seconds). */
  iat: number;
  /** Expiry timestamp (Unix seconds). */
  exp: number;
}

@Injectable()
export class JwtGuard implements CanActivate {
  /**
   * Validates the incoming request by extracting and decoding the Bearer token.
   *
   * @param context  NestJS execution context.
   * @returns true if a well-formed token is present; throws otherwise.
   */
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user: JwtPayload }>();
    const authHeader = request.headers['authorization'];

    if (!authHeader?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or malformed Authorization header');
    }

    const token = authHeader.slice(7);

    // STUB: base64-decode the payload section only — signature is NOT verified.
    // Replace with JwtService.verify(token, { secret: process.env.JWT_SECRET }) for production.
    try {
      const payloadBase64 = token.split('.')[1];
      if (!payloadBase64) throw new Error('Invalid token structure');

      const payloadJson = Buffer.from(payloadBase64, 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as JwtPayload;

      if (!payload.sub) {
        throw new UnauthorizedException('Token missing subject claim');
      }

      request.user = payload;
      return true;
    } catch {
      throw new UnauthorizedException('Token could not be decoded');
    }
  }
}
