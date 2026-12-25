import { useEffect, useState } from "react";

/** Seconds left, counted from when the server's snapshot arrived. */
export function useCountdown(msLeft: number, at: number) {
	const [now, setNow] = useState(() => performance.now());
	useEffect(() => {
		const t = setInterval(() => setNow(performance.now()), 200);
		return () => clearInterval(t);
	}, []);
	return Math.max(0, msLeft - Math.max(0, now - at)) / 1000;
}
