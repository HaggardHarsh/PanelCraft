import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const cfg = loadConfig();
if (!process.env.AI_SECRET) process.stdout.write(JSON.stringify({ event: 'warning', message: 'AI_SECRET is not set; sessions reset when the service restarts.' }) + '\n');
const app = createApp(cfg);
app.server.listen(cfg.port, cfg.host, () => {
  process.stdout.write(
    JSON.stringify({ event: 'listening', port: cfg.port, static: cfg.staticDir, text: cfg.text.provider, image: cfg.image.provider, killSwitch: cfg.killSwitchEnv || app.store.killSwitch }) + '\n',
  );
});
const stop = () => void app.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
