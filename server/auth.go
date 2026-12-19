package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/mail"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/resend/resend-go/v3"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	codeTTL      = 10 * time.Minute
	codeAttempts = 5
	sessionTTL   = 30 * 24 * time.Hour
)

type User struct {
	ID    uint   `json:"id"`
	Email string `json:"email" gorm:"type:varbinary(254);uniqueIndex;not null"`
	Role  string `json:"role" gorm:"size:16;not null"`
}

type authAccount struct {
	User
	PasswordHash string `json:"-" gorm:"type:char(60);not null"`
}

// Expiry timestamps are Unix seconds, independent of the MySQL connection time zone.
type authCode struct {
	Email     string `gorm:"type:varbinary(254);primaryKey"`
	CodeHash  string `gorm:"type:char(60);not null"`
	Attempts  int
	ExpiresAt int64 `gorm:"index"`
}

// A separate table preserves the registration table and its existing primary key.
type authResetCode authCode

type codePurpose string

const (
	registrationCode codePurpose = "注册"
	resetCode        codePurpose = "重置密码"
)

// GORM selects the table from the concrete model type.
func (p codePurpose) record(v *authCode) any {
	if p == resetCode {
		return (*authResetCode)(v)
	}
	return v
}

type authSession struct {
	TokenHash string `gorm:"type:char(64);primaryKey"`
	UserID    uint   `gorm:"index;not null"`
	ExpiresAt int64  `gorm:"index"`
}

type authLimit struct {
	KeyHash   string `gorm:"type:char(64);primaryKey"`
	Hits      int
	ExpiresAt int64 `gorm:"index"`
}

type authSender func(ctx context.Context, email, code string, purpose codePurpose) error

type authService struct {
	db         *gorm.DB
	secure     bool
	adminEmail string
	guestUser  *User
	send       authSender
	dummyHash  []byte
}

func newAuth(db *gorm.DB, secure bool) (*authService, error) {
	key := strings.TrimSpace(os.Getenv("RESEND_API_KEY"))
	from := strings.TrimSpace(os.Getenv("RESEND_FROM"))
	var send authSender
	if key != "" && from != "" {
		client := resend.NewClient(key)
		send = func(ctx context.Context, email, code string, purpose codePurpose) error {
			_, err := client.Emails.SendWithContext(ctx, &resend.SendEmailRequest{
				From: from, To: []string{email}, Subject: string(purpose) + "验证码",
				Text: fmt.Sprintf("你的%s验证码是 %s，10 分钟内有效。请勿转发。如非本人操作，请忽略。", purpose, code),
			})
			return err
		}
	}
	return newAuthService(db, secure, os.Getenv("ADMIN_EMAIL"), send)
}

func newAuthService(db *gorm.DB, secure bool, admin string, send authSender) (*authService, error) {
	adminEmail := authEmail(admin)
	if strings.TrimSpace(admin) != "" && adminEmail == "" {
		return nil, errors.New("ADMIN_EMAIL 格式错误")
	}
	if err := db.AutoMigrate(&authAccount{}, &authCode{}, &authResetCode{}, &authSession{}, &authLimit{}); err != nil {
		return nil, err
	}
	// Keep the bcrypt work comparable for unknown and registered addresses.
	dummy, err := bcrypt.GenerateFromPassword([]byte(rand.Text()), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	var guestUser *User
	switch strings.ToLower(strings.TrimSpace(os.Getenv("GUEST_ACCESS"))) {
	case "", "normal":
	case "full":
		var guest authAccount
		err := db.Where("email = ?", "guest@local").First(&guest).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			hash, hashErr := bcrypt.GenerateFromPassword([]byte(rand.Text()), bcrypt.DefaultCost)
			if hashErr != nil {
				return nil, hashErr
			}
			guest = authAccount{
				User:         User{Email: "guest@local", Role: "user"},
				PasswordHash: string(hash),
			}
			if err := db.Create(&guest).Error; err != nil {
				return nil, err
			}
		} else if err != nil {
			return nil, err
		}
		guestUser = &guest.User
	default:
		return nil, errors.New("GUEST_ACCESS 仅支持 normal 或 full")
	}
	return &authService{db: db, secure: secure, adminEmail: adminEmail, guestUser: guestUser, send: send, dummyHash: dummy}, nil
}

func (s *authService) removeExpired(now time.Time) error {
	for _, table := range []any{&authSession{}, &authCode{}, &authResetCode{}, &authLimit{}} {
		if err := s.db.Where("expires_at <= ?", now.Unix()).Delete(table).Error; err != nil {
			return err
		}
	}
	return nil
}

func (s *authService) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("POST /api/auth/code", s.code)
	mux.HandleFunc("POST /api/auth/reset-code", s.resetCode)
	mux.HandleFunc("POST /api/auth/reset", s.reset)
	mux.HandleFunc("POST /api/auth/password", s.password)
	mux.HandleFunc("POST /api/auth/register", s.register)
	mux.HandleFunc("POST /api/auth/login", s.login)
	mux.HandleFunc("POST /api/auth/logout", s.logout)
}

// Only accept a bare ASCII mailbox, never a display name or recipient list.
func authEmail(raw string) string {
	email := strings.TrimSpace(raw)
	if len(email) > 254 || strings.IndexFunc(email, func(r rune) bool { return r > 127 }) >= 0 {
		return ""
	}
	a, err := mail.ParseAddress(email)
	if err != nil || a.Address != email || strings.IndexByte(email, '@') > 64 {
		return ""
	}
	return strings.ToLower(email)
}

func authDigest(value string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(value)))
}

func authDBError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	fail(w, http.StatusInternalServerError, "认证服务暂时不可用")
	return true
}

// Reserve a fixed-window slot under a row lock, including across server instances.
func (s *authService) allow(w http.ResponseWriter, r *http.Request, key string, max int, window time.Duration) bool {
	var allowed bool
	err := s.db.WithContext(r.Context()).Transaction(func(tx *gorm.DB) error {
		limit := authLimit{KeyHash: authDigest(key)}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&limit).Error; err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Take(&limit).Error; err != nil {
			return err
		}
		now := time.Now()
		if limit.ExpiresAt <= now.Unix() {
			limit.Hits = 0
			limit.ExpiresAt = now.Add(window).Unix()
		}
		if limit.Hits >= max {
			return nil
		}
		allowed = true
		limit.Hits++
		return tx.Model(&limit).Updates(&limit).Error
	})
	if authDBError(w, err) {
		return false
	}
	if !allowed {
		fail(w, http.StatusTooManyRequests, "请求过于频繁，请稍后再试")
	}
	return allowed
}

func (s *authService) allowIP(w http.ResponseWriter, r *http.Request, max int) bool {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	return s.allow(w, r, r.URL.Path+":ip:"+ip, max, 10*time.Minute)
}

func (s *authService) code(w http.ResponseWriter, r *http.Request) {
	s.issueCode(w, r, registrationCode)
}

func (s *authService) resetCode(w http.ResponseWriter, r *http.Request) {
	s.issueCode(w, r, resetCode)
}

func (s *authService) issueCode(w http.ResponseWriter, r *http.Request, purpose codePurpose) {
	var in struct {
		Email string `json:"email"`
	}
	if !decode(w, r, &in) {
		return
	}
	email := authEmail(in.Email)
	if email == "" {
		fail(w, 400, "邮箱格式错误")
		return
	}
	if s.send == nil {
		fail(w, 503, "未配置邮件服务，暂时无法发送验证码")
		return
	}
	key := "code:" + email
	if purpose == resetCode {
		key = "reset-code:" + email
	}
	if !s.allowIP(w, r, 10) || !s.allow(w, r, key, 1, time.Minute) {
		return
	}
	db := s.db.WithContext(r.Context())
	var count int64
	if authDBError(w, db.Model(&authAccount{}).Where("email = ?", email).Count(&count).Error) {
		return
	}
	if purpose == registrationCode && count != 0 {
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		fail(w, 500, "生成验证码失败")
		return
	}
	code := fmt.Sprintf("%06d", n.Int64())
	hash, err := bcrypt.GenerateFromPassword([]byte(code), bcrypt.DefaultCost)
	if err != nil {
		fail(w, 500, "生成验证码失败")
		return
	}
	v := authCode{Email: email, CodeHash: string(hash), ExpiresAt: time.Now().Add(codeTTL).Unix()}
	if purpose == resetCode && count == 0 {
		// Do the same bcrypt work without creating a code for an unknown address.
		writeJSON(w, 200, map[string]bool{"ok": true})
		return
	}
	record := purpose.record(&v)
	if authDBError(w, db.Clauses(clause.OnConflict{UpdateAll: true}).Create(record).Error) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	if err := s.send(ctx, email, code, purpose); err != nil {
		// Only revoke this delivery, not a later replacement.
		cleanup, stop := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
		defer stop()
		err := s.db.WithContext(cleanup).Where("email = ? AND code_hash = ?", email, v.CodeHash).Delete(record).Error
		if authDBError(w, err) {
			return
		}
		if purpose == registrationCode {
			fail(w, 502, "验证码发送失败，请稍后再试")
			return
		}
		// A delivery error must not reveal that this address is registered.
		log.Print("重置密码验证码发送失败")
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

var authCodePattern = regexp.MustCompile(`^[0-9]{6}$`)

type codeInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Code     string `json:"code"`
}

func validPassword(password string) bool {
	return len(password) >= 8 && len(password) <= 72
}

func (s *authService) readCodeInput(w http.ResponseWriter, r *http.Request) *codeInput {
	var in codeInput
	if !decode(w, r, &in) {
		return nil
	}
	in.Email = authEmail(in.Email)
	if in.Email == "" || !validPassword(in.Password) || !authCodePattern.MatchString(in.Code) {
		fail(w, 400, "请检查邮箱、密码（8–72 字节）和六位验证码")
		return nil
	}
	if !s.allowIP(w, r, 30) {
		return nil
	}
	return &in
}

const invalidCode = "验证码错误、已过期或尝试次数过多"

// An invalid code is not a transaction error: its failed attempt must commit.
// A later DB error in the same transaction restores a consumed code.
func consumeCode(tx *gorm.DB, purpose codePurpose, in *codeInput) (bool, error) {
	var v authCode
	record := purpose.record(&v)
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("email = ?", in.Email).Find(record).Error; err != nil {
		return false, err
	}
	if v.ExpiresAt <= time.Now().Unix() || v.Attempts >= codeAttempts {
		return false, nil
	}
	if bcrypt.CompareHashAndPassword([]byte(v.CodeHash), []byte(in.Code)) != nil {
		return false, tx.Model(record).Update("attempts", v.Attempts+1).Error
	}
	return true, tx.Delete(record).Error
}

func (s *authService) register(w http.ResponseWriter, r *http.Request) {
	in := s.readCodeInput(w, r)
	if in == nil {
		return
	}
	email := in.Email
	account := authAccount{User: User{Email: email, Role: "user"}}
	token := rand.Text()
	err := s.db.WithContext(r.Context()).Transaction(func(tx *gorm.DB) error {
		ok, err := consumeCode(tx, registrationCode, in)
		if err != nil || !ok {
			return err
		}
		if email == s.adminEmail {
			account.Role = "admin"
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		account.PasswordHash = string(hash)
		if err := tx.Create(&account).Error; err != nil {
			return err
		}
		return createAuthSession(tx, account.ID, token)
	})
	if authDBError(w, err) {
		return
	}
	if account.ID == 0 {
		fail(w, 400, invalidCode)
		return
	}
	s.signedIn(w, account.User, token)
}

func (s *authService) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decode(w, r, &in) {
		return
	}
	email := authEmail(in.Email)
	if email == "" || !validPassword(in.Password) {
		fail(w, 401, "邮箱或密码错误")
		return
	}
	if !s.allowIP(w, r, 60) || !s.allow(w, r, "login:"+email, 10, 10*time.Minute) {
		return
	}
	var a authAccount
	token := rand.Text()
	// Serialize password verification and session creation with password changes.
	err := s.db.WithContext(r.Context()).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("email = ?", email).Find(&a).Error; err != nil {
			return err
		}
		hash := s.dummyHash
		if a.ID != 0 {
			hash = []byte(a.PasswordHash)
		}
		if bcrypt.CompareHashAndPassword(hash, []byte(in.Password)) != nil || a.ID == 0 {
			a.ID = 0
			return nil
		}
		return createAuthSession(tx, a.ID, token)
	})
	if authDBError(w, err) {
		return
	}
	if a.ID == 0 {
		fail(w, 401, "邮箱或密码错误")
		return
	}
	s.signedIn(w, a.User, token)
}

func createAuthSession(db *gorm.DB, id uint, token string) error {
	return db.Create(&authSession{UserID: id, TokenHash: authDigest(token), ExpiresAt: time.Now().Add(sessionTTL).Unix()}).Error
}

func (s *authService) cookie(token string) *http.Cookie {
	name := "auth_session"
	if s.secure {
		name = "__Host-auth_session"
	}
	age := int(sessionTTL / time.Second)
	if token == "" {
		age = -1
	}
	return &http.Cookie{Name: name, Value: token, MaxAge: age, Path: "/", HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode}
}

func (s *authService) signedIn(w http.ResponseWriter, user User, token string) {
	http.SetCookie(w, s.cookie(token))
	writeJSON(w, 200, map[string]User{"user": user})
}

func (s *authService) sessionUser(r *http.Request) (*User, error) {
	cookie, err := r.Cookie(s.cookie("").Name)
	if err != nil || cookie.Value == "" {
		return s.guestUser, nil
	}
	db := s.db.WithContext(r.Context())
	id := db.Model(&authSession{}).Select("user_id").Where("token_hash = ? AND expires_at > ?", authDigest(cookie.Value), time.Now().Unix())
	var user User
	err = db.Model(&authAccount{}).Where("id = (?)", id).Find(&user).Error
	if err != nil || user.ID == 0 {
		if err == nil && s.guestUser != nil {
			return s.guestUser, nil
		}
		return nil, err
	}
	return &user, nil
}

func (s *authService) current(r *http.Request) *User {
	user, _ := s.sessionUser(r)
	return user
}

func (s *authService) me(w http.ResponseWriter, r *http.Request) {
	user, err := s.sessionUser(r)
	if !authDBError(w, err) {
		writeJSON(w, 200, map[string]*User{"user": user})
	}
}

func (s *authService) logout(w http.ResponseWriter, r *http.Request) {
	var in struct{}
	if !decode(w, r, &in) {
		return
	}
	clear := s.cookie("")
	if cookie, err := r.Cookie(clear.Name); err == nil {
		db := s.db.WithContext(r.Context())
		if authDBError(w, db.Where("token_hash = ?", authDigest(cookie.Value)).Delete(&authSession{}).Error) {
			return
		}
	}
	http.SetCookie(w, clear)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
