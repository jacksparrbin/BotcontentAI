import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions';
// @ts-ignore
import input from 'input';
import { logger } from '../src/utils/logger';
import { config } from '../src/config';

async function auth() {
  const apiId = config.telegram.apiId;
  const apiHash = config.telegram.apiHash;

  if (!apiId || !apiHash) {
    logger.error('Auth', 'Vui long dien TELEGRAM_API_ID, TELEGRAM_API_HASH vao thong so moi truong (.env)');
    return;
  }

  const stringSession = new StringSession(''); 
  const client = new TelegramClient(stringSession, apiId, apiHash, { connectionRetries: 5 });

  await client.start({
    phoneNumber: async () => await input.text('Nhap so dien thoai (VD: +84912345678): '),
    password: async () => await input.text('Nhap mat khau 2FA (neu co): '),
    phoneCode: async () => await input.text('Nhap ma xac nhan Telegram gui ban: '),
    onError: (err) => logger.error('Auth', `Loi xac thuc: ${err.message}`)
  });

  const sessionStr = client.session.save();
  logger.info('Auth', 'Xac thuc thanh cong!');
  console.log('\n=============================================');
  console.log('TELEGRAM_SESSION cua ban la:');
  console.log(sessionStr as unknown as string);
  console.log('=============================================\n');
  console.log('Copy doan code tren vao file .env (dong TELEGRAM_SESSION)');

  process.exit(0);
}

auth();
