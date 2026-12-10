FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY database ./database

RUN npm ci --ignore-scripts
RUN npm run build --workspace=@epoch/api

FROM node:24-alpine AS runtime
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY database ./database

RUN npm ci --omit=dev --ignore-scripts && npm install --no-save tsx@4.20.5
COPY --from=builder /app/packages /app/packages
COPY --from=builder /app/apps/api/dist /app/apps/api/dist

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["node", "--import", "tsx", "apps/api/src/main.ts"]
