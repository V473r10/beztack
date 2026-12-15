const KB = 1024;
const UNITS = ["KB", "MB", "GB", "TB"] as const;

/** A size as File owners read it: "800 bytes", "12.5 KB", "1.5 MB", "12 GB". */
export function formatBytes(bytes: number): string {
  if (bytes < KB) {
    return `${bytes} bytes`;
  }
  let value = bytes / KB;
  let unit = 0;
  while (value >= KB && unit < UNITS.length - 1) {
    value /= KB;
    unit += 1;
  }
  return `${Number(value.toFixed(1))} ${UNITS[unit]}`;
}
