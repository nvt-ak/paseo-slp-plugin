export type TimestampFormatOptions = {
  locale?: string | string[];
  timeZone?: string;
};

/** Render evidence timestamps in the viewer's locale without changing the
 * stored ISO value. Invalid input remains visible instead of becoming a
 * misleading date. */
export function formatTimestamp(value: string | null | undefined, options: TimestampFormatOptions = {}): string {
  if (!value) return "Unknown";
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(options.locale, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "short",
      hour12: false,
      ...(options.timeZone ? { timeZone: options.timeZone } : {}),
    }).format(instant);
  } catch {
    return value;
  }
}

export function timestampAccessibilityLabel(label: string, value: string): string {
  return `${label}: ${formatTimestamp(value)}. Exact ISO timestamp: ${value}`;
}
