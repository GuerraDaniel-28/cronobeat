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
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: serverUrl.startsWith("http://"),
        },
      }
    : {}),
};

export default config;
