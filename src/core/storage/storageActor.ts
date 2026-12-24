let username = '';

export function setStorageActor(value?: string): boolean {
  const next = (value || '').trim().toLowerCase();
  if (username === next) return false;
  username = next;
  return true;
}

export function getStorageActor(): string {
  return username;
}
