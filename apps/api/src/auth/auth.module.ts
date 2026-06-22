/**
 * @file auth.module.ts
 * @description NestJS auth module. Exports JwtGuard so feature modules can
 * import it rather than providing it themselves.
 *
 * In a production implementation this module would also configure @nestjs/jwt
 * with the JWT_SECRET and JWT_EXPIRY env vars, and register a Passport strategy.
 */

import { Module } from '@nestjs/common';
import { JwtGuard } from './jwt.guard';

@Module({
  providers: [JwtGuard],
  exports: [JwtGuard],
})
export class AuthModule {}
