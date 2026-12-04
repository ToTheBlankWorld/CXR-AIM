/**
 * WorkstationConfigStore — port of SharedPrefsWorkstationConfigStore
 * (manual host/port, re-validated on load).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WorkstationAddress, validateHost } from '../workstation';

const K_HOST = 'pilss_workstation_config.workstation_host';
const K_PORT = 'pilss_workstation_config.workstation_port';

export async function getManualWorkstation(): Promise<WorkstationAddress | null> {
  const host = await AsyncStorage.getItem(K_HOST);
  if (!host) return null;
  if (validateHost(host) !== null) return null;
  const portNum = Number.parseInt((await AsyncStorage.getItem(K_PORT)) ?? '', 10);
  return { host, port: Number.isFinite(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 8000 };
}

export async function setManualWorkstation(a: WorkstationAddress): Promise<void> {
  await Promise.all([AsyncStorage.setItem(K_HOST, a.host), AsyncStorage.setItem(K_PORT, String(a.port))]);
}

export async function clearManualWorkstation(): Promise<void> {
  await Promise.all([AsyncStorage.removeItem(K_HOST), AsyncStorage.removeItem(K_PORT)]);
}
