# Build: compila a aplicação Angular.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx ng build --configuration production

# Runtime: nginx serve só os estáticos (com fallback de SPA). Não há proxy: o
# navegador chama a API direto em :8080, liberada por CORS_ALLOWED_ORIGIN.
FROM nginx:1.29-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html
EXPOSE 80
