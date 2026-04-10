import { processItem } from './processor/deepseek';
import { publishToTwitterRandomLang } from './publisher/twitter-publisher';
import { isPublishPaused, sendAdminAlert } from './bot/telegram-bot';
import { prisma } from './db';
import { logger } from './utils/logger';
import { cleanupMedia } from './utils/media-downloader';

import { crawlTwitterEngagement } from './crawlers/twitter-crawler';

// Mutex flags
let isProcessing = false;
let isPublishingTwitter = false;
let isCrawlingEngagement = false;

/**
 * Tuần tra danh sách VIP (Siêu sao) mỗi tiếng 1 lần
 */
async function doCrawlEngagement() {
  if (isCrawlingEngagement) return;
  isCrawlingEngagement = true;
  try {
    await crawlTwitterEngagement();
  } catch (e: any) {
    logger.error('Scheduler', `Lỗi khi đi tuần tra VIP: ${e.message}`);
  } finally {
    isCrawlingEngagement = false;
  }
}

/**
 * Reset các item bị kẹt ở trạng thái 'processing' về 'pending'
 */
async function resetStalledItems() {
  try {
    const staleThreshold = new Date(Date.now() - 5 * 60 * 1000); 
    const result = await prisma.content.updateMany({
      where: {
        status: 'processing',
        updatedAt: { lt: staleThreshold }
      },
      data: { status: 'pending' }
    });
    if (result.count > 0) {
      logger.info('Scheduler', `Reset ${result.count} item bị kẹt về 'pending'.`);
    }
  } catch (e: any) {
    logger.error('Scheduler', `Lỗi khi reset stalled items: ${e.message}`);
  }
}

/**
 * AI Xào nấu nội dung (DeepSeek)
 */
async function doProcess() {
  if (isProcessing) return;
  isProcessing = true;
  try {
    const pendingItems = await prisma.content.findMany({
      where: { status: 'pending' },
      take: 5,
      orderBy: { createdAt: 'asc' }
    });

    for (const item of pendingItems) {
      try {
        await prisma.content.update({
          where: { id: item.id },
          data: { status: 'processing' }
        });
        await processItem(item);
      } catch (itemErr: any) {
        logger.error('Scheduler', `Lỗi xử lý item #${item.id}: ${itemErr.message}`);
        await prisma.content.update({
          where: { id: item.id },
          data: { status: 'failed', error: itemErr.message }
        }).catch(() => {});
      }
    }
  } catch (e: any) {
    logger.error('Scheduler', `Lỗi khi process AI: ${e.message}`);
  } finally {
    isProcessing = false;
  }
}

/**
 * Đăng bài lên X (Twitter) - Bao gồm cả Repost và Engagement (Comment)
 */
async function doPublishTwitter() {
  if (isPublishPaused || isPublishingTwitter) return;
  isPublishingTwitter = true;
  try {
    const item = await prisma.content.findFirst({
      where: { status: 'approved' },
      orderBy: [
        { sourceType: 'desc' }, // Ưu tiên tin tức (manual_x, telegram) trước engagement
        { createdAt: 'asc' }
      ]
    });

    if (item) {
      try {
        const tweetContent = item.tweetEn || item.tweetJp || item.tweetVi || item.originalText;
        await publishToTwitterRandomLang(item);
        
        await prisma.content.update({
          where: { id: item.id },
          data: { status: 'published', publishedAt: new Date() }
        });

        const taskType = item.sourceType === 'engagement_twitter' ? 'Comment đạo' : 'Đăng bài';
        logger.info('Scheduler', `Item #${item.id} [${taskType}] đã lên X thành công.`);
        
        let alertMsg = `✅ ${taskType} thành công bản #${item.id}`;
        if (item.sourceType === 'engagement_twitter') {
          alertMsg = `💬 **ENGAGEMENT THÀNH CÔNG**\n👤 **KOL**: ${item.sourceId}\n📝 **Nội dung**: ${tweetContent}\n🔗 **Link gốc**: ${item.originalText}`;
        }
        await sendAdminAlert(alertMsg);
        
        if (item.mediaPath) await cleanupMedia(item.mediaPath);
      } catch (tweetErr: any) {
        logger.error('Scheduler', `Lỗi bắn X #${item.id}: ${tweetErr.message}`);
        await sendAdminAlert(`❌ Lỗi bắn X #${item.id}: ${tweetErr.message}`);
        
        await prisma.content.update({
          where: { id: item.id },
          data: { status: 'failed', error: `Twitter error: ${tweetErr.message}` }
        });
      }
    }
  } catch (e: any) {
    logger.error('Scheduler', `Lỗi hệ thống Publisher X: ${e.message}`);
  } finally {
    isPublishingTwitter = false;
  }
}

/**
 * Vòng lặp đăng bài ngẫu nhiên (Tránh bị X quét pattern robot)
 */
async function startTaskRotatorLoop() {
  const minMin = 5; // Toi thieu 5 phut
  const maxMin = 15; // Toi da 15 phut
  const randomMs = Math.floor(Math.random() * (maxMin - minMin + 1) + minMin) * 60 * 1000;
  
  logger.info('Scheduler', `[KẾ HOẠCH] Nhiệm vụ X tiếp theo sau ${Math.round(randomMs/1000/60)} phút...`);
  
  setTimeout(async () => {
    try {
      const pendingCount = await prisma.content.count({
        where: { status: 'approved' }
      });
      if (pendingCount > 0) {
        await doPublishTwitter();
      }
    } catch (e) {
      logger.error('Scheduler', `Lỗi trong vòng lặp rotator: ${e}`);
    }
    startTaskRotatorLoop();
  }, randomMs);
}

/**
 * Tự động dọn dẹp Database bài cũ (> 7 ngày)
 */
async function cleanupOldRecords() {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const oldItems = await prisma.content.findMany({
      where: { createdAt: { lt: sevenDaysAgo } },
      select: { mediaPath: true }
    });

    for (const item of oldItems) {
      if (item.mediaPath) await cleanupMedia(item.mediaPath);
    }

    await prisma.content.deleteMany({
      where: { createdAt: { lt: sevenDaysAgo } }
    });
  } catch (err: any) {
    logger.error('Scheduler', `Lỗi dọn dẹp DB: ${err.message}`);
  }
}

export function startScheduler() {
  logger.info('Scheduler', 'Bắt đầu bộ lập lịch TỰ ĐỘNG ENGAGEMENT + MANUAL... ');

  resetStalledItems();
  cleanupOldRecords();

  // Khởi chạy tuần tra VIP đầu tiên (sau 30s)
  setTimeout(() => doCrawlEngagement(), 30 * 1000);
  // Khởi chạy AI xử lý (sau 60s)
  setTimeout(() => doProcess(), 60 * 1000);
  // Khởi chạy Publisher (sau 90s)
  setTimeout(() => doPublishTwitter(), 90 * 1000);

  // Vòng lặp Tuần tra VIP mỗi 60 phút
  setInterval(doCrawlEngagement, 60 * 60 * 1000);

  // Vòng lặp AI (mỗi 30s)
  setInterval(doProcess, 30 * 1000);

  // Vòng lặp Publisher X
  startTaskRotatorLoop();

  // Dọn dẹp mỗi ngày
  setInterval(cleanupOldRecords, 24 * 60 * 60 * 1000);
}
