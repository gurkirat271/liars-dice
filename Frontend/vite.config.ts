import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
	devtools: {
		// Remove this `apply` property to enable devtools for build as well
		apply: "serve",
	},
	plugins: [react(), tailwindcss()],
	server: {
		// The client shares the pure game rules and message types with the server.
		fs: { allow: [".."] },
		proxy: {
			"/api": "http://localhost:3001",
			"/socket.io": { target: "http://localhost:3001", ws: true },
		},
	},
});
