package main

import (
	"context"
	"crypto/rsa"
	"errors"
	"github.com/golang-jwt/jwt/v5"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	httpadapter "umccare/diagnostic/internal/adapters/inbound/http"
	"umccare/diagnostic/internal/adapters/outbound/postgres"
	rediscache "umccare/diagnostic/internal/adapters/outbound/redis"
	"umccare/diagnostic/internal/application/health"
	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/application/usecase"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "healthcheck" {
		if !healthy() {
			os.Exit(1)
		}
		return
	}
	if e := run(); e != nil {
		slog.Error("diagnostic startup failed; verify DATABASE_URL and listen address")
		os.Exit(1)
	}
}
func run() error {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return errors.New("DATABASE_URL required")
	}
	db, e := postgres.New(context.Background(), dsn)
	if e != nil {
		return e
	}
	defer db.Close()
	if os.Getenv("MIGRATE_ON_START") == "1" {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		err := db.Migrate(ctx)
		cancel()
		if err != nil {
			return err
		}
	}

	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8009"
	}
	issuer, audience, keyPath := os.Getenv("JWT_ISSUER"), os.Getenv("JWT_AUDIENCE"), os.Getenv("JWT_PUBLIC_KEY_FILE")
	var key *rsa.PublicKey
	if issuer != "" || audience != "" || keyPath != "" {
		if issuer == "" || audience == "" || keyPath == "" {
			return errors.New("JWT issuer, audience and key must be configured together")
		}
		raw, err := os.ReadFile(keyPath)
		if err != nil {
			return errors.New("cannot load JWT public key")
		}
		key, err = jwt.ParseRSAPublicKeyFromPEM(raw)
		if err != nil {
			return errors.New("invalid RSA public key")
		}
	}
	var cache ports.ReadCache
	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		redisURL = os.Getenv("UMC_REDIS_URL")
	}
	if redisURL != "" {
		configured, err := rediscache.New(redisURL)
		if err != nil {
			return err
		}
		defer configured.Close()
		cache = configured
	}

	server := &http.Server{Addr: addr, Handler: httpadapter.New(health.New(db), httpadapter.Options{App: usecase.NewCached(db, time.Now, cache), Auth: httpadapter.NewJWT(key, issuer, audience), Ready: db.BusinessReady}), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 5 * time.Second,
		// Give the 10-second handler time to return its response before the gateway's 15-second limit.
		WriteTimeout: 22 * time.Second, IdleTimeout: 30 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- server.ListenAndServe() }()
	select {
	case e = <-done:
		if errors.Is(e, http.ErrServerClosed) {
			return nil
		}
		return e
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return server.Shutdown(shutdown)
	}
}

// Reuse the application binary for container readiness; no shell or curl image is needed.
func healthy() bool {
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = "127.0.0.1:8009"
	}
	if strings.HasPrefix(address, ":") {
		address = "127.0.0.1" + address
	}
	if strings.HasPrefix(address, "0.0.0.0:") {
		address = "127.0.0.1:" + strings.TrimPrefix(address, "0.0.0.0:")
	}
	client := http.Client{Timeout: 2 * time.Second}
	response, err := client.Get("http://" + address + "/health/ready")
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusOK
}
