FROM node:24.24.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY index.html tsconfig.json vite.config.ts ./
COPY docs/ docs/
COPY src/ src/
# "contracts" is a second build context, see docker-compose.yml.
COPY --from=contracts . /contracts/
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31.7-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
