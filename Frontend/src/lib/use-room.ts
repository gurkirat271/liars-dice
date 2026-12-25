import { useEffect, useState } from "react";
import type { Ack, RoomView } from "../../../Backend/src/shared/protocol.ts";
import { useApp } from "./app-context.ts";
import { navigate } from "./router.ts";

export interface RoomState {
	view: RoomView | null;
	/** When the snapshot arrived, so countdowns do not depend on the device clock. */
	at: number;
	error: string | null;
	connected: boolean;
}

/** Subscribes to a room, and resubscribes after every reconnect. */
export function useRoom(code: string, screen = false): RoomState {
	const { socket, toast } = useApp();
	const [state, setState] = useState<RoomState>({
		view: null,
		at: 0,
		error: null,
		connected: socket.connected,
	});

	useEffect(() => {
		const open = async () => {
			setState((s) => ({ ...s, connected: true }));
			const ack: Ack = await socket.emitWithAck(
				screen ? "room:screen" : "room:open",
				{ code },
			);
			if (ack.ok) return;
			if (ack.error === "NOT_JOINED") navigate(`/join/${code}`, true);
			else setState((s) => ({ ...s, error: ack.error }));
		};
		const onState = (view: RoomView) => {
			if (view.code === code)
				setState({
					view,
					at: performance.now(),
					error: null,
					connected: true,
				});
		};
		const onDisconnect = () =>
			setState((s) => ({ ...s, connected: false }));
		const onLeft = (reason?: string) => {
			if (reason) toast(reason);
			navigate("/", true);
		};

		socket.on("state", onState);
		socket.on("connect", open);
		socket.on("disconnect", onDisconnect);
		socket.on("left", onLeft);
		if (socket.connected) void open();
		return () => {
			socket.off("state", onState);
			socket.off("connect", open);
			socket.off("disconnect", onDisconnect);
			socket.off("left", onLeft);
			if (socket.connected) socket.emit("room:close", {});
		};
	}, [socket, code, screen, toast]);

	return state;
}
