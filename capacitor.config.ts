import type { CapacitorConfig } from "@capacitor/cli";

const DEFAULT_SERVER_URL = "https://cronobeat.vercel.app";
const serverUrl = process.env.CRONOBEAT_SERVER_URL?.trim() || DEFAULT_SERVER_URL;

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
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
    allowNavigation: [
      "*",
      "cronobeat.vercel.app",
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
