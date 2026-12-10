// Date and number display. Numbers are always shown exactly as stored: never rounded into a different value.

const TZ = "Asia/Kolkata";

export function dateTe(iso: string): string {
  return new Date(iso).toLocaleDateString("te-IN", { day: "numeric", month: "long", timeZone: TZ });
}

export function dateEn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: TZ });
}

export function timeEn(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });
}

/** The time in Telugu, e.g. "6:11 సాయంత్రం". */
export function timeTe(iso: string): string {
  return new Date(iso).toLocaleTimeString("te-IN", { hour: "numeric", minute: "2-digit", dayPeriod: "short", timeZone: TZ });
}

/** A YYYY-MM-DD date at midday IST, so it formats as the same calendar day everywhere. */
export const dayIso = (date: string) => `${date}T06:30:00.000Z`;

export function num(value: number): string {
  return String(value);
}
