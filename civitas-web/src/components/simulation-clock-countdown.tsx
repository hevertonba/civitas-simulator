"use client";

import { useEffect, useState } from "react";

export default function SimulationClockCountdown({
  closesAt,
  initialSeconds,
  isRunning,
}: {
  closesAt: string | null;
  initialSeconds: number | null;
  isRunning: boolean;
}) {
  const [seconds, setSeconds] = useState(initialSeconds ?? 0);

  useEffect(() => {
    if (!isRunning || !closesAt) return;

    const update = () => {
      setSeconds(Math.max(0, Math.ceil((Date.parse(closesAt) - Date.now()) / 1000)));
    };

    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [closesAt, isRunning]);

  if (!isRunning || !closesAt) return <span>Aguardando início</span>;

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  return (
    <time dateTime={closesAt}>
      {String(hours).padStart(2, "0")}:
      {String(minutes).padStart(2, "0")}:
      {String(remainingSeconds).padStart(2, "0")}
    </time>
  );
}
