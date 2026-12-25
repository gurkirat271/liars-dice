import { createContext, useContext } from "react";
import type { Socket } from "socket.io-client";
import type { Ack, Me } from "../../../Backend/src/shared/protocol.ts";

export interface AppContext {
	me: Me;
	socket: Socket;
	/** Sends a command and shows the server's error, if any. */
	send(event: string, payload?: object): Promise<Ack>;
	toast(message: string): void;
	logout(): void;
}

export const Ctx = createContext<AppContext | null>(null);
export const useApp = () => useContext(Ctx)!;
