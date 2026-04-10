import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs';
import { logger } from './logger';

const execPromise = promisify(exec);
const DOWNLOAD_DIR = path.join(process.cwd(), 'data', 'downloads');

if (!fs.existsSync(DOWNLOAD_DIR)) {
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

export interface MediaDownloadResult {
  filePath: string;
  mediaType: 'video' | 'image';
  caption: string;
}

/**
 * Tai media (Video/Anh) tu bat ky mxh nao bang yt-dlp (MIEN PHI)
 */
export async function downloadAnyMedia(url: string): Promise<MediaDownloadResult | null> {
  const downloadId = Date.now() + '_' + Math.floor(Math.random() * 1000);
  const tempDir = path.join(DOWNLOAD_DIR, downloadId);
  
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  const outputPath = path.join(tempDir, `media_%(id)s.%(ext)s`);

  try {
    logger.info('MediaDownloader', `Dang tai media (yt-dlp): ${url}...`);
    
    // Command yt-dlp: Lay title va tai file
    const { stdout: title } = await execPromise(`/opt/homebrew/bin/yt-dlp --get-title "${url}"`).catch(() => ({ stdout: '' }));
    
    const command = `/opt/homebrew/bin/yt-dlp -o "${outputPath}" "${url}" --no-playlist`;
    await execPromise(command);

    // Lay file trong thu muc temp vua tao
    const files = fs.readdirSync(tempDir);
    if (files.length > 0) {
      const fileName = files[0];
      const finalDest = path.join(DOWNLOAD_DIR, `${downloadId}_${fileName}`);
      
      // Di chuyen file ra ngoai thu muc downloads de cleanup de dang
      fs.renameSync(path.join(tempDir, fileName), finalDest);
      
      // Xoa thu muc temp
      fs.rmSync(tempDir, { recursive: true, force: true });

      const isVideo = fileName.endsWith('.mp4') || fileName.endsWith('.mkv') || fileName.endsWith('.webm') || fileName.endsWith('.mov');

      return {
        filePath: finalDest,
        mediaType: isVideo ? 'video' : 'image',
        caption: title.trim()
      };
    }

    return null;
  } catch (error: any) {
    logger.error('MediaDownloader', `Loi khi tai bang yt-dlp: ${error.message}`);
    // Cleanup temp dir on error
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    return null;
  }
}

/**
 * Xoa media de giai phong dung luong
 */
export async function cleanupMedia(filePath?: string | null) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      logger.info('MediaDownloader', `Da xoa file giai phong bo nho: ${path.basename(filePath)}`);
    }
  } catch (err: any) {
    logger.warn('MediaDownloader', `Khong the xoa file: ${err.message}`);
  }
}
