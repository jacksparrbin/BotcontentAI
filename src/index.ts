import { initBot } from './bot/telegram-bot';
import { startScheduler } from './scheduler';
import { logger } from './utils/logger';

async function main() {
  logger.info('System', '--- Content Bot MANUAL ONLY Start ---');

  try {
    // 1. Khởi tạo Telegram Bot (Để nhận link và lệnh từ User)
    initBot();

    // 2. Khởi động bộ lập lịch X (Manual Link -> AI -> X)
    startScheduler();

    logger.info('System', 'Bot đang trong trạng thái THỤ ĐỘNG - Chờ link từ User.');
  } catch (error: any) {
    logger.error('System', `Lỗi khi khởi động: ${error.message}`);
    process.exit(1);
  }
}

main();

process.on('unhandledRejection', (reason) => {
  logger.error('System', `Unhandled Rejection: ${reason}`);
});
process.on('uncaughtException', (error) => {
  logger.error('System', `Uncaught Exception: ${error.message}`);
});
