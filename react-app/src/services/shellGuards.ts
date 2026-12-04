/**
 * Shell guards — port of AuthenticatedShell's unpair rule: manual sessions
 * survive unpair; QR sessions bounce to Welcome.
 */
import { LoginMode } from './models';
import { getPairedWorkstation } from './stores/pairingStore';

export async function shellShouldLeaveForUnpaired(
  loginMode: LoginMode | null,
  authState: string,
): Promise<boolean> {
  if (loginMode === 'MANUAL') return false;
  const paired = await getPairedWorkstation();
  return !paired && authState === 'AUTHENTICATED';
}
