FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api .

# compose の healthcheck で busybox の wget を使うため alpine にする
FROM alpine:3.21
COPY --from=build /out/api /usr/local/bin/api
USER nobody
EXPOSE 8080
CMD ["api"]
