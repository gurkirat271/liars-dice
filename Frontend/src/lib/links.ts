export const joinLink = (code: string) => `${location.origin}/join/${code}`;

/** Returns false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		// The clipboard API is missing on plain http, such as a phone opening http://<your-ip>:3001.
		const box = document.createElement("textarea");
		box.value = text;
		box.style.position = "fixed";
		document.body.append(box);
		box.select();
		const copied = document.execCommand("copy");
		box.remove();
		return copied;
	}
}
