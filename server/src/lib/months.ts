/** First and last day of a `YYYY-MM` month, and the months either side. */
export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const shift = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  return { start: `${month}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), prev: shift(-1), next: shift(1) };
}

export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
