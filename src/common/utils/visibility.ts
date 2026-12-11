import { Prisma } from '@prisma/client';

/** Users that viewerId (if signed in) may see in lists: active and not blocked by the viewer. */
export function visibleUser(viewerId?: string | null): Prisma.UserWhereInput {
  return {
    isActive: true,
    ...(viewerId ? { blocksReceived: { none: { blockerId: viewerId } } } : {}),
  };
}

/** Listings that may be shown publicly: not hidden by a moderator, owner visible. */
export function visibleProperty(viewerId?: string | null): Prisma.PropertyWhereInput {
  return { isHidden: false, owner: visibleUser(viewerId) };
}
