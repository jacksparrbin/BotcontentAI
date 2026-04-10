import { Page } from 'puppeteer-core';
import { prisma } from '../db';
import { logger } from '../utils/logger';
import { 
  ensureLoggedIn, 
  saveCookies, 
  takeErrorScreenshot, 
  takeSuccessScreenshot, 
  resetTwitterBrowser 
} from '../utils/twitter-browser';
import * as fs from 'fs';
import * as path from 'path';

const MAX_TWEET_LENGTH = 270;

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class TwitterPublisher {
  async publish(item: any): Promise<void> {
    try {
      const tweetContent = item.tweetEn || 
                           item.tweetJp || 
                           item.tweetVi || 
                           item.rewrittenTextEn || 
                           item.rewrittenTextJp || 
                           item.rewrittenText || 
                           item.originalText;

      await this.basePublish(item, tweetContent);
    } catch (error: any) {
      logger.error('TwitterPublisher', `Loi khi publish vao X: ${error.message}`);
      throw error;
    }
  }

  async basePublish(item: any, tweetContent: string | null) {
    if (!tweetContent) {
      logger.warn('TwitterPublisher', `Item #${item.id} khong co noi dung tweet/comment`);
      return;
    }

    let fullText = tweetContent;
    if (fullText.length > MAX_TWEET_LENGTH) {
      fullText = fullText.substring(0, MAX_TWEET_LENGTH - 3) + '...';
    }

    const maxAttempts = 2;
    let attempts = 0;

    while (attempts < maxAttempts) {
      attempts++;
      try {
        const pg = await ensureLoggedIn('publisher');
        if (!pg) throw new Error('Khong the dang nhap X');

        const isEngagement = item.sourceType === 'engagement_twitter';

        if (attempts === 1 && !isEngagement) {
          logger.info('TwitterPublisher', 'Dang lam am tai khoan (Luot feed)...');
          await pg.goto('https://x.com/home', { waitUntil: 'networkidle2', timeout: 90000 }).catch(() => {});
          await delay(3000);
          await pg.evaluate(() => window.scrollBy(0, 500));
          await delay(2000);
        }

        let hasMedia = !isEngagement && !!(item.mediaPath || item.mediaUrl);
        if (hasMedia && (!item.mediaPath || !fs.existsSync(item.mediaPath))) {
          logger.info('TwitterPublisher', `Media bi mat, dang tai lai tu: ${item.originalText}...`);
          try {
            const { downloadAnyMedia } = await import('../utils/media-downloader');
            const recovered = await downloadAnyMedia(item.originalText);
            if (recovered && recovered.filePath) {
              item.mediaPath = recovered.filePath;
              await prisma.content.update({ where: { id: item.id }, data: { mediaPath: recovered.filePath } });
              logger.info('TwitterPublisher', 'Da khoi phuc media thanh cong!');
            } else {
              hasMedia = false;
            }
          } catch (e) {
            hasMedia = false;
          }
        }

        if (isEngagement) {
          const tweetId = item.originalText.split('/status/')[1]?.split('?')[0];
          if (!tweetId) throw new Error(`Khong tim thay Tweet ID tu URL: ${item.originalText}`);
          const replyUrl = `https://twitter.com/intent/tweet?in_reply_to=${tweetId}&text=${encodeURIComponent(fullText)}`;
          logger.info('TwitterPublisher', `Dang di "comment dao" tai bài của siêu sao...`);
          await pg.goto(replyUrl, { waitUntil: 'networkidle2', timeout: 90000 });
        } else if (!hasMedia) {
          const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(fullText)}`;
          logger.info('TwitterPublisher', `Dang dung Intent URL: ${intentUrl.substring(0, 50)}...`);
          await pg.goto(intentUrl, { waitUntil: 'networkidle2', timeout: 90000 });
        } else {
          logger.info('TwitterPublisher', 'Dang vao trang compose/post (Co media)...');
          await pg.goto('https://x.com/compose/post', { waitUntil: 'networkidle2', timeout: 90000 });
        }
        await delay(5000);

        if (hasMedia) {
          let tweetBox = await this.findTextbox(pg);
          if (tweetBox) {
            await tweetBox.focus();
            await pg.evaluate((text) => {
              const el = document.querySelector('div[data-testid="tweetTextarea_0"]') as HTMLElement;
              if (el) { el.focus(); document.execCommand('insertText', false, text); }
            }, fullText);
            await pg.keyboard.press(' '); await pg.keyboard.press('Backspace');
          }
          const fileInput = await pg.waitForSelector('input[data-testid="fileInput"]', { timeout: 20000 });
          if (fileInput) {
            await fileInput.uploadFile(item.mediaPath!);
            const waitTime = item.mediaPath!.endsWith('.mp4') ? 60000 : 20000;
            await delay(waitTime);
          }
        }
        
        await pg.screenshot({ path: path.join(process.cwd(), 'data', `pre-post-check-${item.id}.png`) }).catch(() => {});

        const postBtnBox = await pg.evaluate(() => {
          const btn = document.querySelector('[data-testid="tweetButton"]') || 
                      document.querySelector('[data-testid="tweetButtonInline"]') ||
                      Array.from(document.querySelectorAll('span')).find(s => 
                        s.innerText === 'Post' || s.innerText === 'Tweet' || 
                        s.innerText === 'Đăng' || s.innerText === 'đăng'
                      )?.parentElement;
          if (btn) {
            const { left, top, width, height } = btn.getBoundingClientRect();
            return { x: left + width / 2, y: top + height / 2 };
          }
          return null;
        });

        if (postBtnBox) {
          await pg.mouse.click(postBtnBox.x, postBtnBox.y);
          logger.info('TwitterPublisher', `Da click nut "Post" tai toa do.`);
        } else {
          for (let i = 0; i < 15; i++) { await pg.keyboard.press('Tab'); await delay(100); }
          await pg.keyboard.press('Enter');
        }
        
        await delay(5000);
        await pg.keyboard.down('Control'); await pg.keyboard.press('Enter'); await pg.keyboard.up('Control');
        
        await delay(15000); 
        const finalUrl = pg.url();
        const stillInComposer = finalUrl.includes('/compose/post') || 
                                (finalUrl.includes('intent/tweet') && (await pg.$('[data-testid="tweetButton"]')));

        if (stillInComposer) {
          await takeErrorScreenshot(pg, `failed-confirm-${item.id}`);
          throw new Error('Tweet/Comment chua duoc gui di (van dang o trang soan thao)');
        }

        logger.info('TwitterPublisher', `Da thuc hien xong nhiem vu #${item.id}!`);
        await takeSuccessScreenshot(pg, `success-${item.id}`);
        await saveCookies(pg);
        return; 

      } catch (err: any) {
        logger.error('TwitterPublisher', `Loi o lan thu ${attempts}: ${err.message}`);
        if (err.message.includes('timeout') || err.message.includes('ABORTED')) {
          const { resetTwitterPage } = await import('../utils/twitter-browser');
          await resetTwitterPage('publisher');
        }
        if (attempts >= maxAttempts) throw err;
        await delay(5000);
      }
    }
  }

  private async findTextbox(pg: Page) {
    const selectors = ['div[data-testid="tweetTextarea_0"]', 'div[role="textbox"]'];
    for (const s of selectors) {
      try {
        const el = await pg.waitForSelector(s, { timeout: 5000 });
        if (el) return el;
      } catch {}
    }
    return null;
  }
}

export const twitterPublisher = new TwitterPublisher();
export async function publishToTwitterRandomLang(item: any) { return twitterPublisher.publish(item); }
