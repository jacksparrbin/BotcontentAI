import OpenAI from 'openai';
import { config } from '../config';
import { logger } from '../utils/logger';
import { prisma } from '../db';
import stringSimilarity from 'string-similarity';
import { downloadAnyMedia, cleanupMedia } from '../utils/media-downloader';

const apiKey = config.deepseek.apiKey;
const openai = apiKey ? new OpenAI({
  baseURL: 'https://api.deepseek.com',
  apiKey: apiKey,
}) : null;

/**
 * Xu ly item bang DeepSeek AI:
 * 1. Kiem tra trung lap (Similarity 70%)
 * 2. Rewrite, translate (VI, EN, JP), tao tweet va hashtag
 */
export async function processItem(item: any) {
  if (!openai) {
    logger.warn('DeepSeek', 'DEEPSEEK_API_KEY chua duoc cau hinh');
    return;
  }
  
  logger.info('DeepSeek', `Dang xu ly item #${item.id} (MULTI-LANG: VI-EN-JP)`);

  const contentToProcess = item.sourceType === 'instagram' ? item.originalCaption : item.originalText;
  const isDuplicate = await checkDuplicate(contentToProcess);
  if (isDuplicate) {
    logger.info('DeepSeek', `Item #${item.id} trung lap 70%+, bo qua.`);
    await cleanupMedia(item.mediaPath); // Don dep media neu bi trung lap
    await prisma.content.update({
      where: { id: item.id },
      data: { status: 'rejected', error: 'Duplicate content' }
    });
    return;
  }

  const isEngagement = item.sourceType === 'engagement_twitter';
  
  try {
    let prompt = '';
    
    if (isEngagement) {
      prompt = `
Ban la mot nguoi dung Twitter (X) thuc thu, thong minh, di dom va co gu.
NHIEM VU: Hay doc bài viet duoi day, NHAN DIEN ngon ngu cua no và viet mot CAU BINH LUAN (Reply) thuc su thu vi, dac sac de tra loi vao bai nay.

Yeu cau:
- NGON NGU: Dung dung ngon ngu goc cua bai viet (Tieng Anh -> Anh, Han -> Han, Nhat -> Nhat...).
- PHONG CACH: Ngan gon (duoi 100 ky tu), mang tinh chat tuong tac cao (co the la mot loi khen nhe nhang, mot cau hoi mo, hoac mot cau ca khia hai huoc nhung lich su).
- TU NHIEN: Dung nhu mot nguoi dung that dang lướt X, dung emoji phu hop.
- KHONG dung hashtag, KHONG link, KHONG gioi thieu ban la bot.
- CHI TRA VE NOI DUNG REPLY, KHONG GIAI THICH.

BAI VIET CUA SIEU SAO:
"""
${item.originalCaption || 'Video/Media only'}
"""

TRA VE JSON CHINH XAC:
{
  "comment": "..."
}
`;
    } else {
      const isInstagram = item.sourceType === 'instagram';
      let instructions = '';
      if (isInstagram) {
        instructions = `
Ban dang dong vai mot KOC/Influencer toan cau.
NHIEM VU: Rephrase lai caption tu Instagram sang 3 ngon ngu: TIENG NHAT, TIENG ANH, TIENG VIET.
PHONG CACH: Vui ve, than thien, gan gui (Friendly & Cheerful).
`;
      } else {
        instructions = `
Ban la mot Content Bot chuyen gia Tai chinh toan cau.
NHIEM VU: Xu ly tin tuc phuc tap va dich/viet lai sang 3 ngon ngu: TIENG NHAT, TIENG ANH, TIENG VIET.
PHONG CACH: Chuyen nghiep, khach quan, vung vang (News style).
`;
      }

      prompt = `
${instructions}
YEU CAU NOI DUNG:
1. TWEET TIENG NHAT (tweetJP): Toi da 250 ky tu. 
2. TWEET TIENG ANH (tweetEN): Toi da 250 ky tu. 
3. TWEET TIENG VIET (tweetVI): Toi da 250 ky tu.

BAI GOC:
"""
${isInstagram ? item.originalCaption : (item.originalCaption || item.originalText)}
"""

TRA VE JSON CHINH XAC:
{
  "shouldPublish": true,
  "tweetJP": "...",
  "tweetEN": "...",
  "tweetVI": "..."
}
`;
    }

    const response = await openai.chat.completions.create({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: "You are a witty social media expert. Output ONLY valid JSON." },
        { role: "user", content: prompt }
      ],
      response_format: { type: "json_object" }
    });

    const result = JSON.parse(response.choices[0].message.content || '{}');

    if (isEngagement) {
      await prisma.content.update({
        where: { id: item.id },
        data: {
          tweetEn: result.comment,
          tweetVi: result.comment, // Luu backup
          status: 'approved'
        }
      });
      logger.info('DeepSeek', `Da tao xong binh luan VIP cho item #${item.id}: ${result.comment}`);
    } else {
      if (result.shouldPublish === false) {
        // ... (logic cu giu nguyen)
        await prisma.content.update({ where: { id: item.id }, data: { status: 'rejected' } });
        return;
      }

      await prisma.content.update({
        where: { id: item.id },
        data: {
          rewrittenText: result.tweetVI,
          rewrittenTextEn: result.tweetEN,
          rewrittenTextJp: result.tweetJP,
          tweetVi: result.tweetVI,
          tweetEn: result.tweetEN,
          tweetJp: result.tweetJP,
          status: 'approved'
        }
      });
      logger.info('DeepSeek', `Da xu ly xong tin tuc item #${item.id}`);
    }

  } catch (error: any) {
    logger.error('DeepSeek', `Loi khi xu ly item #${item.id}: ${error.message}`);
    await prisma.content.update({
      where: { id: item.id },
      data: { status: 'failed', error: error.message }
    });
  }
}

export async function generateTaskReply(trendingText: string): Promise<string | null> {
  if (!openai || !trendingText) return null;
  
  try {
    const prompt = `
Ban la mot nguoi dung Twitter (X) thuc thu. 
NHIEM VU: Hay doc noi dung bai viet nay, nhan dien ngon ngu cua no va viet mot cau tra loi (Reply) bang CHINH NGON NGU DO.

Yeu cau:
- TOI DA 80 KY TU. 
- Van phong: Giong nguoi binh thuong, tu nhien, than thien (casual tone).
- NGON NGU: Neu bai viet tieng Nhat thi reply tieng Nhat, tieng Anh thi reply tieng Anh, tieng Viet thi reply tieng Viet.
- NOI DUNG: Phu hop voi bai viet (cam on, cau hoi, hoac y kien ngan).
- KHONG hashtag, KHONG link.
- CHI TRA VE NOI DUNG REPLY, KHONG GIAI THICH.

NOI DUNG BAI VIET:
"${trendingText}"
`;

    const response = await openai.chat.completions.create({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: "You are a Japanese social media user. Reply naturally to tweets." },
        { role: "user", content: prompt },
      ],
      temperature: 0.8,
    });

    const reply = response.choices[0].message.content?.trim() || null;
    return reply;
  } catch (err: any) {
    logger.error('DeepSeek', `Loi khi tao Reply ngau nhien: ${err.message}`);
    return null;
  }
}

async function checkDuplicate(text: string): Promise<boolean> {
  const recentItems = await prisma.content.findMany({
    where: { 
      status: { in: ['approved', 'published_telegram', 'published'] },
      createdAt: { gte: new Date(Date.now() - 24*60*60*1000) }
    },
    select: { originalText: true, rewrittenText: true }
  });

  for (const p of recentItems) {
    const compareText = (p as any).sourceType === 'instagram' ? (p as any).originalCaption : p.originalText;
    if (compareText && stringSimilarity.compareTwoStrings(text, compareText) > 0.7) return true;
    if (p.rewrittenText && stringSimilarity.compareTwoStrings(text, p.rewrittenText) > 0.7) return true;
  }
  return false;
}
