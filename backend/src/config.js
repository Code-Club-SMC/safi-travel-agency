const { MONGO_URL, SECRET_KEY = '', PORT = '4000', NODE_ENV } = process.env;

if (!MONGO_URL) throw new Error('MONGO_URL is missing. Copy .env.example to .env and fill it in.');
if (!/^[0-9a-f]{64}$/i.test(SECRET_KEY)) throw new Error('SECRET_KEY must be 64 hex characters. See .env.example.');

export const config = {
  port: Number(PORT),
  mongoUrl: MONGO_URL,
  secretKey: Buffer.from(SECRET_KEY, 'hex'),
  isProduction: NODE_ENV === 'production',
  // Pakistan time, which has no daylight saving. Report dates start and end at this midnight.
  timeZone: '+05:00',
};
