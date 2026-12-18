// Private rollout. Do not inherit account privileges from a room, admin or beta status.
// Only the authenticated viewer or connector owner can qualify. Ignore client fields.
export function createSummonPilot(db, configured = process.env.SUMMON_PILOT_EMAILS) {
  const allowed = new Set(String(configured || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean));
  // A malformed list or more than the two pilot accounts turns this off for everyone.
  if (!allowed.size || allowed.size > 2 || [...allowed].some(e => !/^[^@\s*]+@[^@\s*]+\.[^@\s*]+$/.test(e)))
    return () => false;
  return userId => {
    if (typeof userId !== 'string' || !userId) return false;
    const row = db.get('SELECT email FROM users WHERE id = ? AND COALESCE(email_unverified, 0) = 0', userId);
    return !!row && allowed.has(String(row.email || '').trim().toLowerCase());
  };
}
