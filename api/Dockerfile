# One image, two uses: applies the SQL migrations (owner role) and runs the API (api_user).
FROM node:24-alpine
# poppler-utils provides pdftotext, used by the API to read imported CVs (R18).
RUN apk add --no-cache poppler-utils
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --silent
COPY drizzle.config.ts ./
COPY src ./src
COPY drizzle ./drizzle
CMD ["npx", "drizzle-kit", "migrate"]
