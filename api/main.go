// Command api は avatar-plaza の API サーバー。
package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

const defaultPort = "8080"

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	// docker compose down などの停止シグナルで、処理中のリクエストを待って終了する。
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	presence := newPresenceServer(allowedOrigins())
	srv := &http.Server{
		Addr:              ":" + port(),
		Handler:           newHandler(presence),
		ReadHeaderTimeout: 5 * time.Second,
	}

	serveErr := make(chan error, 1)
	go func() {
		log.Printf("api listening on %s", srv.Addr)
		serveErr <- srv.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// Shutdown は WebSocket に切り替わった接続を閉じも待ちもしないので、先に閉じ始めて後で待つ。
	presence.hub.closeAll()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return err
	}
	presence.hub.wait(shutdownCtx)
	if err := <-serveErr; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func port() string {
	if p := os.Getenv("PORT"); p != "" {
		return p
	}
	return defaultPort
}

func newHandler(presence *presenceServer) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /ws", presence)
	mux.HandleFunc("GET /healthz", handleHealthz)
	return mux
}

type healthResponse struct {
	Status string `json:"status"`
}

// handleHealthz は api プロセスの生存だけを返す（db の状態は含まない）。
func handleHealthz(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(healthResponse{Status: "ok"}); err != nil {
		log.Printf("write healthz response: %v", err)
	}
}
