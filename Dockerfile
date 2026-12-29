FROM node:22-alpine

WORKDIR /app

COPY package.json ./
COPY server.mjs store.mjs ./
COPY public ./public
COPY demo ./demo

ENV PORT=8787
EXPOSE 8787

CMD ["node", "server.mjs"]
