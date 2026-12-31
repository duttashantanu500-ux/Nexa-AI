/**
 * Safe env helpers for server routes.
 * Never log key values.
 */

export function getApiKey(...names: string[]): string | null {
  for (const name of names) {
    const v = process.env[name];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

export function requireApiKey(...names: string[]): string {
  const v = getApiKey(...names);
  if (!v) {
    throw new Error(`Missing env: ${names.join(" or ")}`);
  }
  return v;
}
