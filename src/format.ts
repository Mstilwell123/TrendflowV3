export function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${trimNumber(gb)} GB`;
  const mb = bytes / 1024 ** 2;
  if (mb >= 0.1) return `${trimNumber(mb)} MB`;
  return `${Math.round(bytes)} bytes`;
}

export function formatDuration(seconds: number): string {
  if (seconds >= 3600) {
    const hours = seconds / 3600;
    return `${trimNumber(hours)} hours`;
  }
  if (seconds >= 60) {
    const minutes = seconds / 60;
    return `${trimNumber(minutes)} minutes`;
  }
  return `${trimNumber(seconds)} seconds`;
}

export function formatFps(fps: number): string {
  if (Math.abs(fps - Math.round(fps)) < 0.001) return String(Math.round(fps));
  return fps.toFixed(2);
}

function trimNumber(value: number): string {
  const fixed = value.toFixed(2);
  return fixed.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}
