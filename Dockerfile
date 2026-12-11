FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig*.json vite.config.ts ./
COPY src ./src
COPY public ./public
COPY shared ./shared
RUN npm run build

FROM maven:3.9-eclipse-temurin-17 AS backend
WORKDIR /app
COPY backend/pom.xml ./backend/pom.xml
COPY backend/src/main ./backend/src/main
COPY shared ./shared
COPY --from=frontend /app/dist ./backend/src/main/resources/static
RUN mvn -B -f backend/pom.xml -Dmaven.test.skip=true package \
    && cp backend/target/slice-house-*.jar /app/slice-house.jar

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=backend /app/slice-house.jar ./app.jar
ENV SERVER_ADDRESS=0.0.0.0
USER 10001
CMD ["sh", "-c", "exec java -Xmx256m -jar app.jar --server.port=${PORT:-10000}"]
