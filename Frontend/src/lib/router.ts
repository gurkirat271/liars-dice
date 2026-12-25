import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
	listeners.add(fn);
	window.addEventListener("popstate", fn);
	return () => {
		listeners.delete(fn);
		window.removeEventListener("popstate", fn);
	};
};

export function navigate(path: string, replace = false) {
	history[replace ? "replaceState" : "pushState"](null, "", path);
	listeners.forEach((l) => l());
	window.scrollTo(0, 0);
}

export const usePath = () =>
	useSyncExternalStore(subscribe, () => location.pathname);
