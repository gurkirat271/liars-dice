import type { Me } from "../../../Backend/src/shared/protocol.ts";

const KEY = "liars-table-token";
export const getToken = () => localStorage.getItem(KEY);
export const clearToken = () => localStorage.removeItem(KEY);

async function request<T>(path: string, body?: object): Promise<T> {
	const token = getToken();
	const res = await fetch(`/api${path}`, {
		method: body ? "POST" : "GET",
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: body && JSON.stringify(body),
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok)
		throw Object.assign(new Error(data.error ?? "Server unavailable"), {
			status: res.status,
		});
	return data as T;
}

export const fetchMe = () => request<Me>("/me");

export async function signIn(
	mode: "login" | "signup",
	username: string,
	password: string,
): Promise<Me> {
	const { token, me } = await request<{ token: string; me: Me }>(`/${mode}`, {
		username,
		password,
	});
	localStorage.setItem(KEY, token);
	return me;
}

export async function signOut() {
	await request("/logout", {}).catch(() => {});
	clearToken();
}
