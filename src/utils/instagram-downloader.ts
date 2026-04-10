import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { config } from '../config';
import { logger } from './logger';

const DOWNLOAD_DIR = path.join(process.cwd(), 'data', 'downloads');

if (!fs.existsSync(DOWNLOAD_DIR)) {
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

export interface InstagramMedia {
  mediaUrl: string;
  mediaType: 'video' | 'image';
  caption: string;
  shortcode: string;
  localPath?: string;
}

/**
 * Parsed shortcode from Instagram URL
 */
function extractShortcode(url: string): string | null {
  const match = url.match(/\/(?:p|reels|reel)\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

/**
 * Fetch media info from RapidAPI (RocketAPI / Instagram40)
 */
export async function getInstagramMediaInfo(url: string): Promise<InstagramMedia | null> {
  const shortcode = extractShortcode(url);
  
  const isAllInOne = config.rapidapi.host.includes('all-in-one');
  
  const options: any = {
    method: isAllInOne ? 'POST' : 'GET',
    url: isAllInOne 
      ? `https://${config.rapidapi.host}/v1/social/autolink` 
      : `https://${config.rapidapi.host}/post/info`,
    headers: {
      'content-type': 'application/json',
      'x-rapidapi-key': config.rapidapi.key,
      'x-rapidapi-host': config.rapidapi.host
    }
  };

  if (isAllInOne) {
    options.data = { url };
  } else {
    options.params = { shortcode };
  }

  try {
    logger.info('InstagramDownloader', `Dang lay thong tin post (Host: ${config.rapidapi.host}): ${url}...`);
    const response = await axios.request(options);
    const data = response.data;

    let isVideo = false;
    let mediaUrl = '';
    let caption = '';

    if (isAllInOne) {
      // Structure: { title, medias: [{ url, type, quality, extension }] }
      caption = data.title || '';
      const videoMedia = data.medias?.find((m: any) => m.type === 'video');
      const imageMedia = data.medias?.find((m: any) => m.type === 'image');
      
      if (videoMedia) {
        isVideo = true;
        mediaUrl = videoMedia.url;
      } else if (imageMedia) {
        isVideo = false;
        mediaUrl = imageMedia.url;
      }
    } else {
      // Structure Data12 / RocketAPI
      isVideo = data.is_video || data.media_type === 2 || !!data.video_url;
      mediaUrl = data.video_url || data.display_url || data.thumbnail_url;
      caption = data.caption?.text || data.edge_media_to_caption?.edges?.[0]?.node?.text || '';
    }

    if (!mediaUrl) throw new Error('Khong tim thay link media trong phan hoi tu API');

    return {
      mediaUrl,
      mediaType: isVideo ? 'video' : 'image',
      caption: caption || '',
      shortcode: shortcode || 'unknown'
    };
  } catch (error: any) {
    logger.error('InstagramDownloader', `Loi khi goi RapidAPI: ${error.message}`);
    return null;
  }
}

/**
 * Download file to local storage
 */
export async function downloadMedia(media: InstagramMedia): Promise<string | null> {
  const ext = media.mediaType === 'video' ? 'mp4' : 'jpg';
  const fileName = `ig_${media.shortcode}_${Date.now()}.${ext}`;
  const filePath = path.join(DOWNLOAD_DIR, fileName);

  try {
    logger.info('InstagramDownloader', `Dang tai file: ${media.mediaUrl.substring(0, 50)}...`);
    const response = await axios({
      url: media.mediaUrl,
      method: 'GET',
      responseType: 'stream'
    });

    const writer = fs.createWriteStream(filePath);
    response.data.pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on('finish', () => resolve(filePath));
      writer.on('error', (err) => {
        logger.error('InstagramDownloader', `Loi khi luu file: ${err.message}`);
        reject(null);
      });
    });
  } catch (error: any) {
    logger.error('InstagramDownloader', `Loi khi tai media: ${error.message}`);
    return null;
  }
}
