// Days as "2026-12-24", always in the phone's own time zone. toISOString() is not used: it gives the date in London,
// which is already tomorrow during US evenings.
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => day(new Date());
// Noon, so a clock change in the night can never move the day.
export const shiftDay = (from, days) => { const d = new Date(from + 'T12:00:00'); d.setDate(d.getDate() + days); return day(d); };
