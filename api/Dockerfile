# One-shot image: applies the SQL migrations with the owner role.
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --silent
COPY drizzle.config.ts ./
COPY src ./src
COPY drizzle ./drizzle
CMD ["npx", "drizzle-kit", "migrate"]
