/**
 * workstationReachability — health probe used by the Login workstation
 * card and the shell connection row. Never mutates state.
 */
import { getHealth } from './api';
import { isTarisService, WorkstationAddress } from './workstation';

export type Reachability = 'NOT_CONFIGURED' | 'UNKNOWN' | 'CHECKING' | 'ONLINE' | 'OFFLINE';

export async function workstationReachability(address: WorkstationAddress): Promise<Reachability> {
  const res = await getHealth(address);
  return res.ok && isTarisService(res.value.service) ? 'ONLINE' : 'OFFLINE';
}
