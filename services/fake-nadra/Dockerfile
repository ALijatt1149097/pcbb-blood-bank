FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY data ./data
USER node
EXPOSE 4100
CMD ["node", "src/server.js"]
