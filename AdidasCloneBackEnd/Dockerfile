# Multi-stage production NestJS microservices image
FROM node:24-alpine AS builder
WORKDIR /workspace
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts --no-audit
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY apps ./apps
COPY libs ./libs
RUN npm run build
RUN npm prune --omit=dev --ignore-scripts

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder /workspace/package.json ./package.json
COPY --from=builder /workspace/node_modules ./node_modules
COPY --from=builder /workspace/dist ./dist
COPY --from=builder /workspace/libs/contracts/proto ./libs/contracts/proto
COPY --from=builder /workspace/apps/inventory-service/migrations ./apps/inventory-service/migrations
COPY --from=builder /workspace/apps/catalog-service/migrations ./apps/catalog-service/migrations
COPY --from=builder /workspace/apps/customer-service/migrations ./apps/customer-service/migrations
COPY --from=builder /workspace/apps/identity-service/migrations ./apps/identity-service/migrations
COPY --from=builder /workspace/apps/promotion-service/migrations ./apps/promotion-service/migrations
COPY --from=builder /workspace/apps/payment-service/migrations ./apps/payment-service/migrations
COPY --from=builder /workspace/apps/order-service/migrations ./apps/order-service/migrations
USER node
EXPOSE 4301 4302 4101 4102 4103 4104 4105 4106 4107 4108 4109 50052 50053 50054 50055 50056 50057
CMD ["node", "dist/apps/storefront-bff/src/main.js"]
