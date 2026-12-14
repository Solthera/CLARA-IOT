// Clock that ticks every second for live countdowns.
// Dashboard polls every 2 seconds, so a dedicated 1s interval keeps command
// timeout countdowns smooth and responsive between polls.
import { useEffect, useState } from 'react';

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
