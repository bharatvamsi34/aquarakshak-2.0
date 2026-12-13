import { loadConfig } from "./config.ts";
import { openDb } from "./db.ts";
import { createApp } from "./app.ts";

const config = loadConfig(process.env, process.argv.slice(2));
const db = openDb(config.dbPath);
const { app } = createApp({ db, config });

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`AquaRakshak listening on http://localhost:${config.port}`);
  console.log(`Speech provider: ${config.speechProvider}${config.sarvamApiKey ? "" : " (Sarvam key not set)"}`);
  console.log(`AI brain: ${config.openaiApiKey ? `on (${config.openaiModel}, ${config.brainDailyCap} calls a day, natural voice ${config.brainNaturalVoice ? "on" : "off"})` : "key not set (keyword parser)"}`);
  console.log(`Database: ${config.dbPath}`);
  if (config.phone?.skipSignature) console.warn("WARNING: PHONE_SKIP_SIGNATURE is on: X-Twilio-Signature is not checked on /phone routes. Use only for the Twilio trial.");
  if (config.recorder) console.log(`Clip recorder ON: open http://localhost:${config.port}/#/record (saves to ${config.clipsDir})`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
