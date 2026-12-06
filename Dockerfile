# syntax=docker/dockerfile:1
FROM rust:1-alpine3.23 AS build
RUN apk add --no-cache musl-dev
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY public ./public
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target \
    cargo build --locked --release && cp target/release/web-links /web-links

FROM scratch
ENV WEB_LINKS_ADDR=0.0.0.0:8080
COPY --from=build /web-links /web-links
COPY LICENSE /LICENSE
EXPOSE 8080
ENTRYPOINT ["/web-links"]
