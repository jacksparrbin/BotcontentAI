#!/bin/bash

# Script de tu dong dong goi project Content Bot truoc khi mang len VPS
# Project: Content Bot (Telegram to X)

PROJECT_NAME="content-bot-deploy"
BACKUP_FILE="${PROJECT_NAME}.tar.gz"

echo "------------------------------------------------"
echo "🚀 Dang chuan bi dong goi project Content Bot..."
echo "------------------------------------------------"

# 1. Xoa thu muc dist cu de build moi
if [ -d "dist" ]; then
    echo "🗑  Xoa thu muc dist cu..."
    rm -rf dist
fi

# 2. Build TypeScript sang JavaScript
echo "🛠  Dang build project (TypeScript -> JavaScript)..."
npm run build

if [ $? -ne 0 ]; then
    echo "❌ Build that bai! Vui long kiem tra code."
    exit 1
fi

# 3. Nen project vao file .tar.gz
echo "📦 Dang nen project (Loai bo node_modules)..."
tar -czf $BACKUP_FILE \
    --exclude='node_modules' \
    --exclude='.git' \
    --exclude='*.tar.gz' \
    --exclude='*.log' \
    --exclude='data/error-*.png' \
    .

if [ $? -eq 0 ]; then
    echo "------------------------------------------------"
    echo "✅ THANH CONG! File cua ban: $BACKUP_FILE"
    echo "------------------------------------------------"
    echo "👉 BAY GIO HAY LAM THEO CAC BUOC SAU:"
    echo "1. Copy file '$BACKUP_FILE' len VPS (Dung SCP hoac FileZilla)."
    echo "2. Tren VPS, giai nen: tar -xzf $BACKUP_FILE"
    echo "3. Cài dat deps: pnpm install"
    echo "4. Chay bot: pm2 start dist/index.js --name 'content-bot'"
    echo "------------------------------------------------"
else
    echo "❌ Nen file that bai!"
    exit 1
fi
