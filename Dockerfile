# The web app is the same for every processor, so it is built once on the build machine.
FROM --platform=$BUILDPLATFORM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=80 DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server server
COPY shared shared
COPY extensions extensions
COPY --from=web /app/dist dist
RUN mkdir /data && chown node:node /data
# Lets the unprivileged user open port 80.
RUN apk add --no-cache libcap-setcap && setcap cap_net_bind_service=+ep "$(readlink -f "$(which node)")" && apk del libcap-setcap
USER node
VOLUME /data
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/main.ts"]
