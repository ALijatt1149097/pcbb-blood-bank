// Entry point: start listening for requests.
import { config } from './config.js';
import { createApp } from './app.js';

createApp().listen(config.port, () => {
  console.log(`PCBB API listening on port ${config.port}`);
});
