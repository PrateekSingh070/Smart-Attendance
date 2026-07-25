FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Build the React SPA that src/app.js serves from dist/
RUN npm run build

EXPOSE 3000

CMD ["node", "src/server.js"]
