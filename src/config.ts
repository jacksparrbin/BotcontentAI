import dotenv from 'dotenv';

dotenv.config();

export const config = {
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    targetChannel: process.env.TELEGRAM_TARGET_CHANNEL || '',
    adminUsers: (process.env.ADMIN_USER_IDS || '').split(',').map(id => id.trim()),
    apiId: parseInt(process.env.TELEGRAM_API_ID || '0', 10),
    apiHash: process.env.TELEGRAM_API_HASH || '',
    session: process.env.TELEGRAM_SESSION || '',
  },
  twitter: {
    // Dang nhap bang tai khoan X binh thuong (MIEN PHI, khong can API keys)
    username: process.env.TWITTER_USERNAME || '',
    password: process.env.TWITTER_PASSWORD || '',
    email: process.env.TWITTER_EMAIL || '',
    auth_token: process.env.TWITTER_AUTH_TOKEN || '', // Cookie auth_token de dang nhap tu dong (Khong bi verify)
  },
  deepseek: {
    apiKey: process.env.DEEPSEEK_API_KEY || '',
  },
  system: {
    chromePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    isProduction: process.env.NODE_ENV === 'production'
  },
  rapidapi: {
    key: process.env.RAPIDAPI_KEY || '',
    host: process.env.RAPIDAPI_HOST || 'instagram40.p.rapidapi.com'
  }
};
