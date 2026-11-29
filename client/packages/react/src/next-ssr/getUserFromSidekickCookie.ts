import { User } from '@sidekickdb/core';
import { cookies } from 'next/headers.js';

/**
 * @deprecated Please use `getUnverifiedUserFromSidekickCookie` instead
 */
export const getUserFromSidekickCookie = async (
  appId: string,
): Promise<User | null> => {
  return getUnverifiedUserFromSidekickCookie(appId);
};

/**
 * Parses a user object from current Next.JS request context's cookies.
 */
export const getUnverifiedUserFromSidekickCookie = async (
  appId: string,
): Promise<User | null> => {
  const cookieStore = await cookies();
  const name = 'sidekick_user_' + appId;
  let userJSON = cookieStore.get(name);
  // SidekickDB: one-time migration of the cookie set under the old name.
  const oldName = 'instant_user_' + appId;
  const oldCookie = userJSON ? undefined : cookieStore.get(oldName);
  if (oldCookie) {
    userJSON = oldCookie;
    try {
      const attributes = {
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
      } as const;
      cookieStore.set(name, oldCookie.value, {
        ...attributes,
        maxAge: 604800,
      });
      cookieStore.set(oldName, '', { ...attributes, maxAge: 0 });
    } catch (_e) {
      // Cookies can only be set in a Server Action or Route Handler. The
      // client's next sync through the route handler sets the new cookie.
    }
  }
  const user = userJSON ? JSON.parse(decodeURIComponent(userJSON.value)) : null;
  return user;
};
