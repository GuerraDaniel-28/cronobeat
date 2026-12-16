import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env.CRONOBEAT_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: "com.cronobeat.app",
  appName: "CronoBeat",
  webDir: "mobile-web",
  backgroundColor: "#090b0e",
  android: {
    allowMixedContent: true,
    backgroundColor: "#090b0e",
  },
  server: {
    ...(serverUrl ? { url: serverUrl } : {}),
    cleartext: true,
    allowNavigation: [
      "*",
      "*.vercel.app",
      "*.netlify.app",
      "*.onrender.com",
      "*.railway.app",
      "*.fly.dev",
      "localhost",
      "127.0.0.1",
      "10.0.2.2",
    ],
  },
};

export default config;
