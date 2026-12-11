import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** Set by ViewerGuard; undefined for anonymous requests. */
export const ViewerId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): string | undefined => ctx.switchToHttp().getRequest().viewerId,
);
