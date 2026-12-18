# Image untuk Coolify. Node 24 = versi yang dipakai saat pengembangan.
# (Nixpacks hanya punya Node 22.11, sedangkan Tailwind 4.3 butuh minimal 22.12.)
FROM node:24-bookworm-slim

# openssl dibutuhkan mesin query Prisma
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependensi dulu supaya lapisan ini tetap di-cache selama package-lock tidak berubah.
# devDependencies ikut dipasang: dibutuhkan untuk build dan untuk `npx prisma db push` di Terminal Coolify.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
EXPOSE 3100

# File resi & label disimpan di /app/storage: pasang Persistent Storage (volume) ke path ini.
CMD ["npm", "start"]
