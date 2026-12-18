package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

func TestAuthIntegration(t *testing.T) {
	db := testDB(t)
	// Use distinct mailboxes and IP buckets even if testDB reuses the same schema.
	prefix := strings.ToLower(rand.Text())
	addr := func(label string) string { return prefix + "+" + label + "@example.test" }
	ip := make(net.IP, net.IPv6len)
	rand.Read(ip)
	remote := net.JoinHostPort(ip.String(), "1234")

	inbox := make(map[string]string)
	resets := make(map[string]string)
	send := func(_ context.Context, email, code string, purpose codePurpose) error {
		if !authCodePattern.MatchString(code) {
			t.Fatal("expected a six-digit code")
		}
		switch purpose {
		case registrationCode:
			inbox[email] = code
		case resetCode:
			resets[email] = code
		default:
			t.Fatal("unexpected email purpose")
		}
		return nil
	}
	admin := addr("admin")
	s, err := newAuthService(db, true, strings.ToUpper(admin), send)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	s.routes(mux)

	const (
		me           = "/api/me"
		code         = "/api/auth/code"
		register     = "/api/auth/register"
		login        = "/api/auth/login"
		logout       = "/api/auth/logout"
		requestReset = "/api/auth/reset-code"
		reset        = "/api/auth/reset"
		change       = "/api/auth/password"
	)
	type body map[string]string
	call := func(path string, in body, cookie *http.Cookie, want int) (*User, *http.Cookie) {
		t.Helper()
		payload, err := json.Marshal(in)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(payload))
		if path == me {
			r = httptest.NewRequest(http.MethodGet, path, nil)
		}
		r.RemoteAddr = remote
		r.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: got HTTP %d, want %d", path, w.Code, want)
		}
		cookies := w.Result().Cookies()
		if want != 200 {
			if len(cookies) != 0 {
				t.Fatalf("%s: unexpected cookie on failure", path)
			}
			return nil, nil
		}
		if path == me {
			var fields map[string]json.RawMessage
			if json.Unmarshal(w.Body.Bytes(), &fields) != nil || fields["user"] == nil {
				t.Fatal("/api/me must include user, even for guests")
			}
		}
		var out struct {
			User *User `json:"user"`
			OK   bool  `json:"ok"`
		}
		dec := json.NewDecoder(w.Body)
		dec.DisallowUnknownFields()
		if err := dec.Decode(&out); err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		if path == code || path == requestReset || path == reset || path == logout {
			if !out.OK || out.User != nil {
				t.Fatalf("%s: expected only ok:true", path)
			}
		}
		if path == me || path == code || path == requestReset || path == reset {
			if len(cookies) != 0 {
				t.Fatalf("%s: unexpected session cookie", path)
			}
			return out.User, nil
		}
		if len(cookies) != 1 {
			t.Fatalf("%s: expected one cookie", path)
		}
		c := cookies[0]
		if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode || c.Path != "/" || c.Domain != "" {
			t.Fatalf("%s: invalid session cookie attributes", path)
		}
		if path == logout {
			if c.Value != "" || c.MaxAge >= 0 {
				t.Fatal("logout did not clear the cookie")
			}
		} else if out.User == nil || out.User.ID == 0 || c.Value == "" || c.MaxAge <= 0 {
			t.Fatalf("%s: expected a user and session", path)
		}
		return out.User, c
	}
	checkSession := func(c *http.Cookie, want *User) {
		t.Helper()
		got, _ := call(me, nil, c, 200)
		r := httptest.NewRequest(http.MethodGet, me, nil)
		if c != nil {
			r.AddCookie(c)
		}
		for _, user := range []*User{got, s.current(r)} {
			if (user == nil) != (want == nil) || user != nil && *user != *want {
				t.Fatalf("session user: got %+v, want %+v", user, want)
			}
		}
	}

	checkSession(nil, nil)
	call(code, body{"email": "not-an-address"}, nil, 400)
	email := addr("member")
	call(code, body{"email": "  " + strings.ToUpper(email) + " "}, nil, 200)
	call(code, body{"email": email}, nil, 429)
	var v authCode
	if err := db.Where("email = ?", email).Take(&v).Error; err != nil {
		t.Fatal(err)
	}
	if bcrypt.CompareHashAndPassword([]byte(v.CodeHash), []byte(inbox[email])) != nil {
		t.Fatal("expected a hashed verification code for the normalized address")
	}
	password := strings.Repeat("界", 24) // 72 bytes
	in := body{"email": email, "code": inbox[email], "password": password, "role": "admin"}
	call(register, in, nil, 400)
	delete(in, "role")
	for _, invalid := range []string{"1234567", password + "x"} {
		in["password"] = invalid
		call(register, in, nil, 400)
	}
	in["password"] = password
	member, first := call(register, in, nil, 200)
	if member.Email != email || member.Role != "user" {
		t.Fatal("incorrect member identity")
	}
	checkSession(first, member)
	call(register, in, nil, 400) // consumed code
	var account authAccount
	if err := db.First(&account, member.ID).Error; err != nil {
		t.Fatal(err)
	}
	if bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(password)) != nil {
		t.Fatal("expected a bcrypt password hash")
	}
	var session authSession
	if err := db.Where("user_id = ?", member.ID).Take(&session).Error; err != nil {
		t.Fatal(err)
	}
	if session.TokenHash != authDigest(first.Value) {
		t.Fatal("expected a hashed session token")
	}
	_, clear := call(logout, body{}, first, 200)
	if clear.Name != first.Name {
		t.Fatal("logout cleared the wrong cookie")
	}
	checkSession(first, nil)
	call(logout, body{}, nil, 200)

	s.send = nil
	call(code, body{"email": admin}, nil, 503)
	call(requestReset, body{"email": admin}, nil, 503)
	call(login, body{"email": email, "password": "incorrect"}, nil, 401)
	credentials := body{"email": strings.ToUpper(email), "password": password}
	loggedIn, second := call(login, credentials, nil, 200)
	if *loggedIn != *member || second.Value == first.Value {
		t.Fatal("login must issue a fresh session for the same user")
	}
	checkSession(second, member)
	if err := db.Model(&authSession{}).Where("token_hash = ?", authDigest(second.Value)).Update("expires_at", 1).Error; err != nil {
		t.Fatal(err)
	}
	checkSession(second, nil)
	for range 8 {
		call(login, body{"email": email, "password": "incorrect"}, nil, 401)
	}
	call(login, credentials, nil, 429)

	s.send = send
	call(code, body{"email": admin}, nil, 200)
	a, c := call(register, body{"email": admin, "password": "12345678", "code": inbox[admin]}, nil, 200)
	if a.Email != admin || a.Role != "admin" {
		t.Fatal("verified configured address should be an administrator")
	}
	checkSession(c, a)

	expired := addr("expired")
	call(code, body{"email": expired}, nil, 200)
	if err := db.Model(&authCode{}).Where("email = ?", expired).Update("expires_at", 1).Error; err != nil {
		t.Fatal(err)
	}
	call(register, body{"email": expired, "password": password, "code": inbox[expired]}, nil, 400)

	locked := addr("locked")
	call(code, body{"email": locked}, nil, 200)
	wrong := "000000"
	if inbox[locked] == wrong {
		wrong = "111111"
	}
	for range codeAttempts {
		call(register, body{"email": locked, "password": password, "code": wrong}, nil, 400)
	}
	call(register, body{"email": locked, "password": password, "code": inbox[locked]}, nil, 400)

	s.adminEmail = ""
	ordinary := addr("no-admin")
	call(code, body{"email": ordinary}, nil, 200)
	u, other := call(register, body{"email": ordinary, "password": password, "code": inbox[ordinary]}, nil, 200)
	if u.Role != "user" {
		t.Fatal("no administrator should be assigned by default")
	}

	// An unknown mailbox gets the same success response and cooldown, but no mail.
	call(requestReset, body{"email": locked}, nil, 200)
	call(requestReset, body{"email": locked}, nil, 429)
	if resets[locked] != "" {
		t.Fatal("unexpected reset delivery for unknown account")
	}
	call(reset, body{"email": locked, "code": inbox[locked], "password": password}, nil, 400)

	// Changing a password rotates the caller's session and revokes every old one.
	call(requestReset, body{"email": admin}, nil, 200)
	_, another := call(login, body{"email": admin, "password": "12345678"}, nil, 200)
	update := body{"currentPassword": "incorrect", "password": password}
	call(change, update, nil, 401)
	call(change, update, c, 400)
	checkSession(c, a)
	checkSession(another, a)
	update["currentPassword"] = "12345678"
	updated, fresh := call(change, update, c, 200)
	if *updated != *a || fresh.Value == c.Value || fresh.Value == another.Value {
		t.Fatal("change must preserve identity and rotate the session")
	}
	checkSession(c, nil)
	checkSession(another, nil)
	checkSession(fresh, a)
	checkSession(other, u)
	call(reset, body{"email": admin, "code": resets[admin], "password": "new-password"}, nil, 400)
	call(login, body{"email": admin, "password": "12345678"}, nil, 401)
	call(login, body{"email": admin, "password": password}, nil, 200)

	// Do not let bcrypt's 72-byte truncation turn a wrong old password into a match.
	call(change, body{"currentPassword": password + "x", "password": "new-password"}, other, 400)
	for _, invalid := range []string{"short", password + "x"} {
		call(change, body{"currentPassword": password, "password": invalid}, other, 400)
	}
	_, otherLogin := call(login, body{"email": ordinary, "password": password}, nil, 200)
	// Reset codes cannot be used for registration or vice versa.
	call(reset, body{"email": ordinary, "code": inbox[ordinary], "password": "new-password"}, nil, 400)
	call(requestReset, body{"email": " " + strings.ToUpper(ordinary) + " "}, nil, 200)
	call(requestReset, body{"email": ordinary}, nil, 429)
	var rv authResetCode
	if err := db.Where("email = ?", ordinary).Take(&rv).Error; err != nil {
		t.Fatal(err)
	}
	if bcrypt.CompareHashAndPassword([]byte(rv.CodeHash), []byte(resets[ordinary])) != nil {
		t.Fatal("expected a hashed reset code")
	}
	recovery := body{"email": strings.ToUpper(ordinary), "code": resets[ordinary], "password": "new-password"}
	call(register, recovery, nil, 400)
	call(reset, recovery, other, 200)
	checkSession(other, nil)
	checkSession(otherLogin, nil)
	checkSession(fresh, a)
	call(reset, recovery, nil, 400)
	call(login, body{"email": ordinary, "password": password}, nil, 401)
	recovered, signed := call(login, body{"email": ordinary, "password": "new-password"}, nil, 200)
	if *recovered != *u {
		t.Fatal("reset changed account identity")
	}
	checkSession(signed, u)

	call(requestReset, body{"email": email}, nil, 200)
	if resets[email] == wrong {
		wrong = "222222"
	}
	for range codeAttempts {
		call(reset, body{"email": email, "code": wrong, "password": "new-password"}, nil, 400)
	}
	call(reset, body{"email": email, "code": resets[email], "password": "new-password"}, nil, 400)

	s.send = func(ctx context.Context, email, code string, purpose codePurpose) error {
		inbox[email] = code
		return errors.New("simulated delivery failure")
	}
	failed := addr("failed")
	call(code, body{"email": failed}, nil, 502)
	call(register, body{"email": failed, "password": password, "code": inbox[failed]}, nil, 400)
	// A delivery failure revokes the code without exposing account existence.
	if err := db.Where("key_hash = ?", authDigest("reset-code:"+admin)).Delete(&authLimit{}).Error; err != nil {
		t.Fatal(err)
	}
	call(requestReset, body{"email": admin}, nil, 200)
	call(reset, body{"email": admin, "password": password, "code": inbox[admin]}, nil, 400)
	checkSession(fresh, a)
}

func TestPasswordValidation(t *testing.T) {
	// These requests must fail before any database access or delivery.
	mux := http.NewServeMux()
	(&authService{}).routes(mux)
	for _, tc := range []struct {
		path, body string
		status     int
	}{
		{"reset-code", `{"email":"not-an-address"}`, 400},
		{"reset-code", `{"email":"a@example.test","purpose":"register"}`, 400},
		{"reset", `{"email":"a@example.test","code":"12345x","password":"12345678"}`, 400},
		{"reset", `{"email":"a@example.test","code":"000000","password":"short"}`, 400},
		{"reset", `{"email":"a@example.test","code":"000000","password":"` + strings.Repeat("界", 25) + `"}`, 400},
		{"password", `{"currentPassword":"12345678","password":"password"}`, 401},
	} {
		r := httptest.NewRequest(http.MethodPost, "/api/auth/"+tc.path, strings.NewReader(tc.body))
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatalf("%s: got HTTP %d, want %d", tc.path, w.Code, tc.status)
		}
	}
}

func TestPasswordCodeMigrationAndRollback(t *testing.T) {
	db := testDB(t)
	if err := db.AutoMigrate(&authCode{}); err != nil {
		t.Fatal(err)
	}
	in := &codeInput{Email: strings.ToLower(rand.Text()) + "@example.test", Code: "123456"}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.Code), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	legacy := authCode{Email: in.Email, CodeHash: string(hash), ExpiresAt: time.Now().Add(codeTTL).Unix()}
	if err := db.Create(&legacy).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := newAuthService(db, false, "", nil); err != nil {
		t.Fatal(err)
	}
	checkCode := func(purpose codePurpose, want bool) {
		t.Helper()
		err := db.Transaction(func(tx *gorm.DB) error {
			ok, err := consumeCode(tx, purpose, in)
			if ok != want {
				t.Fatalf("%s code: got valid=%v, want %v", purpose, ok, want)
			}
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	checkCode(resetCode, false) // The legacy registration code must not work.
	v := authResetCode(legacy)
	v.ExpiresAt = 1
	if err := db.Create(&v).Error; err != nil {
		t.Fatal(err)
	}
	checkCode(resetCode, false)
	if err := db.Model(&v).Update("expires_at", legacy.ExpiresAt).Error; err != nil {
		t.Fatal(err)
	}
	account := authAccount{User: User{Email: in.Email, Role: "user"}, PasswordHash: string(hash)}
	if err := db.Create(&account).Error; err != nil {
		t.Fatal(err)
	}
	token := rand.Text()
	if err := createAuthSession(db, account.ID, token); err != nil {
		t.Fatal(err)
	}
	abort := errors.New("simulated transaction failure")
	err = db.Transaction(func(tx *gorm.DB) error {
		if ok, err := consumeCode(tx, resetCode, in); err != nil || !ok {
			t.Fatal("reset code unavailable", err)
		}
		if err := replacePassword(tx, &account, "new-password"); err != nil {
			return err
		}
		return abort
	})
	if !errors.Is(err, abort) {
		t.Fatal(err)
	}
	checkCode(registrationCode, true)
	checkCode(resetCode, true)
	var original authAccount
	if err := db.First(&original, account.ID).Error; err != nil || original.PasswordHash != string(hash) {
		t.Fatal("password not restored after rollback", err)
	}
	if err := db.Where("token_hash = ?", authDigest(token)).Take(&authSession{}).Error; err != nil {
		t.Fatal("session not restored after rollback", err)
	}
}
