package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	driver "github.com/go-sql-driver/mysql"
	"github.com/joho/godotenv"
	"gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type app struct {
	db   *gorm.DB
	auth *authService
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	limit := int64(8192)
	if (r.Method == "POST" && r.URL.Path == "/api/skins") || r.Method == "PUT" {
		limit = 4 << 20
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	dec.DisallowUnknownFields()
	if dec.Decode(v) != nil || dec.Decode(new(any)) != io.EOF {
		fail(w, 400, "请求参数有误或内容过大")
		return false
	}
	return true
}

func connect(dsn string) (*gorm.DB, error) {
	cfg, err := driver.ParseDSN(dsn)
	if err != nil || cfg.DBName == "" {
		return nil, errors.New("请配置有效的 MYSQL_DSN 并指定数据库")
	}
	cfg.ParseTime = true
	db, err := gorm.Open(mysql.New(mysql.Config{DSNConfig: cfg}), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		return nil, err
	}
	pool, err := db.DB()
	if err != nil {
		return nil, err
	}
	pool.SetMaxOpenConns(20)
	pool.SetMaxIdleConns(5)
	pool.SetConnMaxLifetime(3 * time.Minute)
	return db, nil
}

func (a *app) handler() http.Handler {
	api := http.NewServeMux()
	a.auth.routes(api)
	a.skinRoutes(api)
	mux := http.NewServeMux()
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		if r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-KT-Request") != "1" {
			fail(w, 403, "请求来源无效")
			return
		}
		api.ServeHTTP(w, r)
	})
	// Serve only the Vite output. Export code is a separate, authenticated chunk.
	static := http.FileServer(http.Dir("../dist"))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "HEAD" {
			http.NotFound(w, r)
			return
		}
		name := r.URL.Path
		if name != path.Clean(name) || strings.ContainsAny(name, "\\:") {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(strings.ToLower(name), "/assets/blueprints-") {
			w.Header().Set("Cache-Control", "private, no-store")
			if a.auth.current(r) == nil {
				fail(w, 401, "请先登录")
				return
			}
		}
		static.ServeHTTP(w, r)
	})
	return http.NewCrossOriginProtection().Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		mux.ServeHTTP(w, r)
	}))
}

func main() {
	if err := godotenv.Load(); err != nil && !os.IsNotExist(err) {
		log.Fatal("无法读取 server/.env")
	}
	db, err := connect(os.Getenv("MYSQL_DSN"))
	if err != nil {
		log.Fatal(err)
	}
	auth, err := newAuth(db, os.Getenv("COOKIE_SECURE") != "false")
	if err != nil {
		log.Fatal(err)
	}
	if err = initLibrary(db); err != nil {
		log.Fatal(err)
	}
	go func() {
		for now := range time.Tick(time.Hour) {
			if err := auth.removeExpired(now); err != nil {
				log.Print("清理过期会话失败")
			}
		}
	}()
	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	server := &http.Server{
		Addr: addr, Handler: (&app{db, auth}).handler(),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second,
		WriteTimeout: 45 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Printf("KT Studio listening on %s", addr)
	log.Fatal(server.ListenAndServe())
}
