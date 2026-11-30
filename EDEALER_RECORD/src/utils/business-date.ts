/**
 * Calendar-date helpers for money records (payment dates, due dates). These are stored as Postgres
 * `DATE` columns: a day, not an instant. Prisma hands them over as `Date` objects at UTC midnight, so
 * they are read and written through their UTC parts.
 *
 * "Today" is the business day in the server's time zone (`TZ`; production runs with
 * `TZ=Asia/Kolkata`), so a due date turns overdue at local midnight, not at UTC midnight.
 */

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * Today's business date as `YYYY-MM-DD`, in the server's local time zone.
 */
export function businessToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Converts a `YYYY-MM-DD` string to the `Date` Prisma expects for a `DATE` column (UTC midnight).
 *
 * @param day - Calendar date `YYYY-MM-DD` (already validated).
 */
export function dateOnlyFromString(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/**
 * Converts a calendar day to an instant for a TIMESTAMP column that stands for a day (the sold date):
 * noon in the server's time zone, so the day reads the same in every nearby zone.
 *
 * @param day - Calendar date `YYYY-MM-DD` (already validated).
 */
export function dayToLocalNoon(day: string): Date {
  return new Date(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10)),
    12,
  );
}

/**
 * Converts a `DATE` column value back to `YYYY-MM-DD` (or `null`).
 *
 * @param value - Value read from a `DATE` column.
 */
export function dateOnlyToString(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}
