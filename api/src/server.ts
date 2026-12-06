import { resolve } from "node:path";
import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const dbPath = process.env.DB_PATH ?? resolve("data/phone-golf.db");
const webDir = process.env.WEB_DIR ?? resolve(import.meta.dirname, "../../web");

const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

const { app } = buildApp({
  dbPath,
  webDir,
  logger: true,
  // For example "U928S254LZ.com.phonegolf.app". See README, "Links into the apps".
  appleAppIds: list(process.env.APPLE_APP_IDS),
  androidCertFingerprints: list(process.env.ANDROID_CERT_SHA256),
  // The store pages, for the homepage and the QR code. See README, "Store links".
  appStoreUrl: process.env.APP_STORE_URL,
  playStoreUrl: process.env.PLAY_STORE_URL,
  fdroidUrl: process.env.FDROID_URL,
  // The GitHub repository with the Android releases, for /android.apk. Empty: no APK link.
  apkRepo: process.env.APK_GITHUB_REPO ?? "ds17f/phone-golf",
  // Caddy is in front of the app (deploy/docker-compose.yml). The app has no host port.
  trustProxy: process.env.TRUST_PROXY === "true",
});
app.listen({ port, host }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
