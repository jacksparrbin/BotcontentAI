import { Page } from 'puppeteer-core';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { ensureLoggedIn, delay } from '../utils/twitter-browser';
import path from 'path';

export async function crawlTwitterEngagement() {
  logger.info('TwitterCrawler', '=== BAT DAU CHIEN DICH ENGAGEMENT VIP ===');
  
  const sources = await prisma.source.findMany({
    where: { type: 'twitter', isActive: true }
  });

  if (sources.length === 0) {
    logger.warn('TwitterCrawler', 'Chua co nguon Twitter nao de engagement.');
    return;
  }

  const pg = await ensureLoggedIn('crawler');
  if (!pg) return;

  for (const source of sources) {
    try {
      const handle = source.handle.replace('@', '');
      const profileUrl = `https://x.com/${handle}`;
      logger.info('TwitterCrawler', `Dang vao tuong nha: @${handle} (${source.name})...`);
      
      await pg.goto(profileUrl, { waitUntil: 'networkidle2', timeout: 60000 });
      await delay(5000);

      // Nhặt bài đăng mới nhất (Bỏ qua bài ghim - Pinned)
      const latestTweetData = await pg.evaluate(() => {
        const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
        for (const art of articles) {
          const isPinned = art.innerHTML.includes('Pinned') || art.querySelector('[data-testid="socialContext"]')?.textContent?.includes('Pinned');
          if (isPinned) continue;

          const linkEl = art.querySelector('a[href*="/status/"]') as HTMLAnchorElement;
          const textEl = art.querySelector('[data-testid="tweetText"]');
          
          if (linkEl && linkEl.href.includes('/status/')) {
            return {
              url: linkEl.href,
              text: textEl ? textEl.textContent : ''
            };
          }
        }
        return null;
      });

      if (latestTweetData && latestTweetData.url) {
        // Kiểm tra xem bài này đã từng tương tác chưa
        const exists = await prisma.content.findFirst({
          where: { originalText: latestTweetData.url }
        });

        if (!exists) {
          logger.info('TwitterCrawler', `Phat hien bai moi tu @${handle}: ${latestTweetData.url}`);
          
          // Lưu vào hàng chờ với tag engagement
          await prisma.content.create({
            data: {
              sourceId: source.handle,
              sourceType: 'engagement_twitter',
              originalText: latestTweetData.url, 
              originalCaption: latestTweetData.text, // Lưu nội dung bài gốc vào đây để DeepSeek đọc
              status: 'pending'
            }
          });
        } else {
          logger.info('TwitterCrawler', `Bai viet tu @${handle} da duoc xu ly truoc do.`);
        }
      }

      // Nghỉ ngơi tí giữa mỗi KOL để tránh AI quét
      await delay(Math.random() * 5000 + 3000);

    } catch (err: any) {
      logger.error('TwitterCrawler', `Loi khi cao tuong @${source.handle}: ${err.message}`);
    }
  }
  
  logger.info('TwitterCrawler', '=== HOAN TAT CHIEN DICH ENGAGEMENT ===');
}
