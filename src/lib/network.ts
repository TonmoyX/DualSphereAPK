import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/**
 * Connection quality for the whole app.
 * - online: the phone has a usable connection (NetInfo). Queries pause while offline and refetch on reconnect.
 * - slow: 2G/3G, or our own API requests have been taking long (a weak 4G or overloaded Wi-Fi shows up here too).
 *   Slow → data saver: feed videos don't start by themselves, uploads are made smaller.
 */
type Net = { online: boolean; slow: boolean };
let state: Net = { online: true, slow: false };
let radioSlow = false;
let measuredSlow = false;
const listeners = new Set<() => void>();

function set(next: Partial<Net>) {
  const merged = { ...state, ...next };
  if (merged.online === state.online && merged.slow === state.slow) return;
  state = merged;
  listeners.forEach((l) => l());
}

function fromNetInfo(s: NetInfoState) {
  // isInternetReachable is null while unknown — only a definite "no" counts as offline
  const online = s.isConnected !== false && s.isInternetReachable !== false;
  radioSlow = s.type === 'cellular' && (s.details?.cellularGeneration === '2g' || s.details?.cellularGeneration === '3g');
  set({ online, slow: online && (radioSlow || measuredSlow) });
}

let started = false;
/** Start watching the connection (once, at app start). */
export function startNetworkWatch() {
  if (started) return;
  started = true;
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((s) => {
      fromNetInfo(s);
      setOnline(state.online);
    }),
  );
  void NetInfo.fetch().then(fromNetInfo).catch(() => {});
}

// Rolling view of how long API requests take: the median of the last 8 decides "slow" (with a margin, so one
// slow request — e.g. the server waking up — doesn't flip it).
const samples: number[] = [];
export function reportLatency(ms: number) {
  samples.push(ms);
  if (samples.length > 8) samples.shift();
  if (samples.length < 3) return;
  const median = [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  measuredSlow = measuredSlow ? median > 1800 : median > 2500;
  set({ slow: state.online && (radioSlow || measuredSlow) });
}

export const isOnline = () => state.online;
export const isSlowNetwork = () => state.slow;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useNetwork = () => useSyncExternalStore(subscribe, () => state, () => state);
