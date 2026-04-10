import TelegramBot from 'node-telegram-bot-api';
import { config } from '../config';
import { prisma } from '../db';
import { logger } from '../utils/logger';

const token = config.telegram.botToken;
export const bot = token ? new TelegramBot(token, { polling: true }) : null;

// Flag để pause/resume auto-publish Twitter
export let isPublishPaused = false;

export function initBot() {
  if (!bot) {
    logger.warn('Bot', 'TELEGRAM_BOT_TOKEN chua duoc cau hinh');
    return;
  }

  logger.info('Bot', 'Dang khoi tao Telegram Bot (MANUAL ONLY MODE)...');

  bot.on('message', async (msg) => {
    if (!msg.text) return;
    
    const isAdmin = checkAdmin(msg.from?.id);
    logger.info('Bot', `Nhan tin nhan tu [${msg.from?.id}] (Admin: ${isAdmin}): ${msg.text.substring(0, 50)}`);

    if (!isAdmin) {
      logger.warn('Bot', `Tu choi tin nhan tu nguoi la: ${msg.from?.id}`);
      return;
    }

    const text = msg.text.trim();

    // Nếu không phải lệnh bắt đầu bằng '/' → Xử lý như link/content cần đăng
    if (!text.startsWith('/')) {
      await processManualContent(text, msg.chat.id);
      return;
    }

    const parts = text.split(' ');
    const cmd = parts[0].toLowerCase();

    try {
      switch (cmd) {
        case '/start':
          await bot.sendMessage(msg.chat.id,
`🚀 *X Content Bot - Manual Mode*

Dán trực tiếp link X (Twitter) hoặc Instagram vào đây để bot xử lý và đăng lại lên kênh X của mày.

*Danh sách lệnh:*
/status - Xem tổng quan hàng đợi
/queue  - Xem các bài đang chờ xử lý
/recent - Xem 5 bài vừa đăng thành công
/retry  - Thử lại các bài bị lỗi đăng X
/logs   - Xem lịch sử lỗi gần đây
/pause  - Tạm dừng đăng bài lên X
/resume - Tiếp tục đăng bài lên X`, { parse_mode: 'Markdown' });
          break;

        case '/status': {
          const pending = await prisma.content.count({ where: { status: 'pending' } });
          const processing = await prisma.content.count({ where: { status: 'processing' } });
          const approved = await prisma.content.count({ where: { status: 'approved' } });
          const published = await prisma.content.count({ where: { status: 'published' } });
          const rejected = await prisma.content.count({ where: { status: 'rejected' } });
          const failed = await prisma.content.count({ where: { status: 'failed' } });

          await bot.sendMessage(msg.chat.id,
`📊 *Báo cáo Trạng thái*
- ⏳ Đang chờ AI: ${pending}
- ⚙️ Đang xử lý: ${processing}
- ✅ Đã duyệt (Chờ đăng X): ${approved}
- 🏁 Đã đăng X thành công: ${published}
- 🚫 Đã bỏ qua: ${rejected}
- ❌ Thất bại: ${failed}

*Trạng thái:* ${isPublishPaused ? '⏸️ ĐANG TẠM DỪNG' : '▶️ ĐANG CHẠY'}`,
            { parse_mode: 'Markdown' });
          break;
        }

        case '/queue': {
          const items = await prisma.content.findMany({
            where: { status: { in: ['pending', 'processing', 'approved'] } },
            orderBy: { createdAt: 'asc' },
            take: 10
          });
          if (items.length === 0) {
            await bot.sendMessage(msg.chat.id, '📭 Hàng đợi hiện đang trống.');
            return;
          }
          const lines = items.map(i =>
            `#${i.id} [${i.status}] ${i.originalText.substring(0, 50)}...`
          );
          await bot.sendMessage(msg.chat.id, `📋 Hàng đợi (${items.length} bài đầu):\n\n${lines.join('\n\n')}`);
          break;
        }

        case '/recent': {
          const items = await prisma.content.findMany({
            where: { status: 'published' },
            orderBy: { publishedAt: 'desc' },
            take: 5
          });
          if (items.length === 0) {
            await bot.sendMessage(msg.chat.id, '📭 Chưa có bài nào được đăng thành công.');
            return;
          }
          const lines = items.map(i =>
            `#${i.id} - ${(i.rewrittenText || i.originalText).substring(0, 80)}...`
          );
          await bot.sendMessage(msg.chat.id, `📰 5 bài vừa đăng gần nhất:\n\n${lines.join('\n\n')}`);
          break;
        }

        case '/pause':
          isPublishPaused = true;
          await bot.sendMessage(msg.chat.id, '⏸️ Đã tạm dừng việc đăng bài lên X.');
          break;

        case '/resume':
          isPublishPaused = false;
          await bot.sendMessage(msg.chat.id, '▶️ Đã kích hoạt lại việc đăng bài lên X.');
          break;

        case '/retry': {
          const failedItems = await prisma.content.updateMany({
            where: { status: 'failed' },
            data: { status: 'pending', error: null }
          });
          await bot.sendMessage(msg.chat.id, `🔄 Đã đưa ${failedItems.count} bài bị lỗi quay lại hàng đợi.`);
          break;
        }

        case '/logs': {
          const recentItems = await prisma.content.findMany({
            orderBy: { updatedAt: 'desc' },
            take: 10,
            select: { id: true, status: true, error: true }
          });
          const lines = recentItems.map(i =>
            `#${i.id} [${i.status}]${i.error ? ' ⚠️ ' + i.error.substring(0, 40) : ' OK'}`
          );
          await bot.sendMessage(msg.chat.id, `📝 Nhật ký hoạt động gần đây:\n${lines.join('\n')}`);
          break;
        }

        default:
          break;
      }
    } catch (err: any) {
      logger.error('Bot', `Lỗi xử lý lệnh: ${err.message}`);
      await bot.sendMessage(msg.chat.id, `❌ Lỗi hệ thống: ${err.message}`);
    }
  });
}

function checkAdmin(userId?: number) {
  if (!userId) return false;
  return config.telegram.adminUsers.includes(userId.toString());
}

/**
 * Xử lý Link dán vào Bot (Manual)
 */
async function processManualContent(text: string, chatId: number) {
  try {
    const isInstagram = text.includes('instagram.com/');
    const isX = text.includes('x.com/') || text.includes('twitter.com/');

    if (isInstagram) {
      if (bot) await bot.sendMessage(chatId, '🔍 Đang tải Video/Ảnh từ Instagram...');
      
      const { getInstagramMediaInfo, downloadMedia } = await import('../utils/instagram-downloader');
      const info = await getInstagramMediaInfo(text);
      
      if (!info) {
        if (bot) await bot.sendMessage(chatId, '❌ Lỗi: Không thể lấy thông tin từ link Instagram này.');
        return;
      }

      const localPath = await downloadMedia(info);
      
      await prisma.content.create({
        data: {
          sourceId: 'manual_ig',
          sourceType: 'instagram',
          originalText: text,
          originalCaption: info.caption,
          mediaUrl: info.mediaUrl,
          mediaPath: localPath,
          mediaType: info.mediaType,
          status: 'pending'
        }
      });
      
      if (bot) await bot.sendMessage(chatId, `✅ Đã tải xong Instagram! Đang chờ DeepSeek viết bài và đăng lên X.`);
    } else if (isX) {
      if (bot) await bot.sendMessage(chatId, '🔍 Đang tải dữ liệu từ X (Twitter)...');
      
      const { downloadAnyMedia } = await import('../utils/media-downloader');
      const info = await downloadAnyMedia(text);
      
      await prisma.content.create({
        data: {
          sourceId: 'manual_x',
          sourceType: 'manual_x',
          originalText: text,
          originalCaption: info?.caption || null,
          mediaPath: info?.filePath || null,
          mediaType: info?.mediaType || null,
          status: 'pending'
        }
      });
      
      if (bot) await bot.sendMessage(chatId, '✅ Đã nhận link X! Đang chờ xử lý AI và đăng ngược lại lên X cho mày.');
    } else {
      // Nội dung text thuần hoặc link khác
      await prisma.content.create({
        data: {
          sourceId: 'manual',
          sourceType: 'manual',
          originalText: text,
          status: 'pending'
        }
      });
      if (bot) await bot.sendMessage(chatId, '✅ Đã nhận nội dung text. Đang chờ xào nấu AI.');
    }
  } catch (e: any) {
    logger.error('Bot', `Lỗi xử lý content: ${e.message}`);
    if (bot) await bot.sendMessage(chatId, `❌ Lỗi: ${e.message}`);
  }
}

export async function sendAdminAlert(message: string) {
  if (!bot) return;
  for (const adminId of config.telegram.adminUsers) {
    try {
      await bot.sendMessage(adminId, `⚠️ BÁO CÁO: ${message}`);
    } catch (e: any) {
      logger.error('Bot', `Không thể gửi alert đến ${adminId}`);
    }
  }
}
