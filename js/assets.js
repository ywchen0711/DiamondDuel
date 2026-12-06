// Every asset URL carries its content hash (written into index.html by tools/stamp.mjs), so a returning player never
// mixes a fresh page with a stale cached texture or sound.
export function asset(path) {
  const v = (typeof window !== 'undefined' && window.__ASSET_V) || {};
  return v[path] ? path + '?v=' + v[path] : path;
}
