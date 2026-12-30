/** In the visitor's own time zone, which is named. */
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "long" }).format(new Date(iso));
}
