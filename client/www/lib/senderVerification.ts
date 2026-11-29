// SidekickDB: whether this server verified the sender. A response without
// `server` comes from a server of another release: count the sender as not
// verified, so the page asks for verification instead of hiding it.
export function serverVerifiedSender(
  data: { server?: { 'verified?': boolean | null } } | undefined,
): boolean {
  if (!data) return true;
  if (!data.server) return false;
  return data.server['verified?'] ?? true;
}
