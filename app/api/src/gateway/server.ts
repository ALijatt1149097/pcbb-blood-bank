// Starts the simulated payment gateway. It runs from the same image as the
// API, in a container of its own:  node dist/gateway/server.js
import { createGateway } from './app.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

const port = Number(process.env.PORT ?? 4200);
createGateway({
  apiKey: required('PAY_API_KEY'),
  webhookSecret: required('PAY_WEBHOOK_SECRET'),
  webhookUrl: required('PAY_WEBHOOK_URL'),
  publicPath: '/fake-pay',
}).listen(port, () => {
  console.log(`Simulated payment gateway listening on port ${port}`);
});
