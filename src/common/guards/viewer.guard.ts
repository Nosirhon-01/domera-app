import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ExtractJwt } from 'passport-jwt';

/**
 * For public endpoints: never rejects. If the request carries a token signed by this server, its user id
 * is available with @ViewerId() — only to hide content from people the viewer blocked.
 *
 * It is not authentication: expired tokens are accepted on purpose, otherwise blocked users would
 * reappear in the app every time the short-lived access token runs out. Never grant access based on it.
 */
@Injectable()
export class ViewerGuard implements CanActivate {
  private readonly jwt = new JwtService({});

  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const token = ExtractJwt.fromAuthHeaderAsBearerToken()(request);
    if (token) {
      try {
        const payload = this.jwt.verify(token, {
          secret: this.config.get<string>('JWT_ACCESS_SECRET') || 'domera_default_access_secret',
          ignoreExpiration: true,
        });
        if (typeof payload?.sub === 'string') request.viewerId = payload.sub;
      } catch {
        // Not our token: anonymous
      }
    }
    return true;
  }
}
