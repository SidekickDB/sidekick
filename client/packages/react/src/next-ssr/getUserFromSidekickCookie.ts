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
  const userJSON = cookieStore.get('sidekick_user_' + appId);
  const user = userJSON ? JSON.parse(decodeURIComponent(userJSON.value)) : null;
  return user;
};
