// World leases last 5 seconds. Keep a heartbeat even when the tab is hidden.
export function roomInterval(hidden: boolean, alone: boolean, failures: number) {
  if (failures > 0) return Math.min(400 * 2 ** Math.min(failures - 1, 3), 3000);
  if (hidden) return 1500;
  return alone ? 900 : 340;
}

export function signalInterval(
  hidden: boolean,
  connected: boolean,
  failures: number,
  negotiating = false,
) {
  if (failures > 0) return Math.min(500 * 2 ** Math.min(failures - 1, 4), 8000);
  if (negotiating && !hidden && !connected) return 150;
  return hidden && connected ? 1500 : 500;
}
