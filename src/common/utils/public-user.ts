import { Prisma } from '@prisma/client';

/** Shown to other users while the account has no name yet. */
const UNNAMED_USER = 'Foydalanuvchi';

export const OWNER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatar: true,
  isVerified: true,
  role: true,
} satisfies Prisma.UserSelect;

export function displayName(name: string | null | undefined): string {
  return name?.trim() || UNNAMED_USER;
}

/** Copy of a user shown to other people: the name is never null. */
export function publicUser<T extends { name: string | null }>(user: T): T {
  return { ...user, name: displayName(user.name) };
}

/** Copy of a record with publicUser() applied to its `key` relation (if it was loaded). */
export function withPublicUser<T>(record: T, key: keyof T): T {
  return record?.[key] ? { ...record, [key]: publicUser(record[key] as any) } : record;
}
