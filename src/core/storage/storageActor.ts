let username = '';
let epoch = 0;

export function setStorageActor(value?: string): boolean {
  const next = (value || '').trim().toLowerCase();
  if (username === next) return false;
  username = next;
  epoch++;
  return true;
}

export function getStorageActor(): string {
  return username;
}

export function getStorageActorEpoch(): number {
  return epoch;
}
