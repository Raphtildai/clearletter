FROM node:20-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
# Download the OCR language data at build time so the first request is fast.
RUN npx tsx -e "import('./server/ocr.ts').then(async m => { await m.ocr(await (await import('sharp')).default({create:{width:200,height:60,channels:3,background:'#fff'}}).jpeg().toBuffer()); process.exit(0) })"
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
CMD ["npx", "tsx", "server/index.ts"]
