FROM node:24-bookworm-slim
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
# tsx is the existing runtime for this TypeScript server.
RUN npm ci --include=dev && npm cache clean --force
COPY backend/ ./
COPY shared/ /app/shared/
ENV NODE_ENV=production AI_HOST=0.0.0.0 AI_REQUIRE_AUTH=true
EXPOSE 4050
USER node
CMD ["node", "--import", "tsx", "product-server.ts"]
