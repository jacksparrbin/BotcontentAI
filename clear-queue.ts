import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import { cleanupMedia } from './src/utils/media-downloader';

const prisma = new PrismaClient();

async function clearQueue() {
  const items = await prisma.content.findMany({
    where: { status: { in: ['pending', 'processing', 'approved', 'published_telegram', 'failed'] } },
    select: { mediaPath: true }
  });

  for (const item of items) {
    if (item.mediaPath) await cleanupMedia(item.mediaPath);
  }

  const { count } = await prisma.content.deleteMany({
    where: { status: { in: ['pending', 'processing', 'approved', 'published_telegram', 'failed'] } }
  });

  console.log(`Da xoa ${count} bai va file media di kem.`);
  await prisma.$disconnect();
}

clearQueue();
