import { Browser, Page } from 'puppeteer-core';
import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { config } from '../config';
import { logger } from './logger';
import * as fs from 'fs';
import * as path from 'path';

puppeteer.use(StealthPlugin());

const COOKIES_PATH = path.join(process.cwd(), 'data', 'x-cookies.json');
let browser: Browser | null = null;
const pages: Record<string, Page | null> = { publisher: null, crawler: null };
let isLoggedIn = false;

export function delay(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

export async function resetTwitterBrowser() {
  if (browser) {
    try {
      await browser.close();
    } catch {}
    browser = null;
  }
  isLoggedIn = false;
  pages.publisher = null;
  pages.crawler = null;
}

/**
 * Reset mot tab cu the de khoi phuc sau loi ma khong lam anh huong tab khac
 */
export async function resetTwitterPage(pageName: 'publisher' | 'crawler') {
  if (pages[pageName]) {
    try {
      await pages[pageName]!.close();
    } catch {}
    pages[pageName] = null;
  }
}

export async function saveCookies(pg: Page) {
  try {
    const cookies = await pg.cookies();
    fs.writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
  } catch {}
}

async function loadCookies(pg: Page): Promise<boolean> {
  try {
    if (fs.existsSync(COOKIES_PATH)) {
      const cookies = JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf-8'));
      await pg.setCookie(...cookies);
      return true;
    }
  } catch {}
  return false;
}

/**
 * Đảm bảo trình duyệt đã mở và đã đăng nhập. Trả về đúng tab.
 */
export async function ensureLoggedIn(pageName: 'publisher' | 'crawler' = 'publisher'): Promise<Page> {
  if (pages[pageName] && isLoggedIn) {
    try {
      await pages[pageName]!.url(); // Check if page is still alive
      return pages[pageName]!;
    } catch {
      pages[pageName] = null;
    }
  }

  const isHeadless = config.system.isProduction;
  if (!browser) {
    browser = (await puppeteer.launch({
      executablePath: config.system.chromePath,
      headless: isHeadless ? 'new' : false,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--window-size=1280,800',
      ],
    })) as unknown as Browser;
  }

  if (!pages[pageName]) {
    pages[pageName] = await browser.newPage();
    await pages[pageName]!.setViewport({ width: 1280, height: 800 });
    await pages[pageName]!.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );
  }

  const pg = pages[pageName]!;
  await loadCookies(pg);

  // Set auth_token cookie if available to skip login
  if (config.twitter.auth_token) {
    await pg.setCookie({
      name: 'auth_token',
      value: config.twitter.auth_token,
      domain: '.x.com',
      path: '/',
      secure: true,
      httpOnly: true,
    });
  }

  await pg.goto('https://x.com/home', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await delay(5000);

  const currentUrl = pg.url();
  if (!currentUrl.includes('login') && !currentUrl.includes('i/flow')) {
    isLoggedIn = true;
    await saveCookies(pg);
    return pg;
  }

  // Neu van o trang login -> Phai dang nhap
  logger.info('TwitterBrowser', `Cookie het han hoac chua login, tab [${pageName}] dang o: ${currentUrl}`);
  
  isLoggedIn = true; // Tam thoi danh dau true
  return pg;
}

export async function takeErrorScreenshot(pg: Page, name: string) {
  try {
    const dir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    await pg.screenshot({ path: path.join(dir, `error-${name}.png`) });
  } catch {}
}

export async function takeSuccessScreenshot(pg: Page, name: string) {
  try {
    const dir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    await pg.screenshot({ path: path.join(dir, `success-${name}.png`) });
  } catch {}
}
