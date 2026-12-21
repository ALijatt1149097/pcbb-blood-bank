// Reads settings from environment variables once, and stops the server early
// with a clear message if something important is missing.
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters long.');

export const config = {
  port: Number(process.env.PORT ?? 4000),
  isProduction: process.env.NODE_ENV === 'production',
  jwtSecret,
  nadraUrl: required('NADRA_URL'),
  nadraApiKey: required('NADRA_API_KEY'),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
};
