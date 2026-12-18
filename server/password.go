package main

import (
	"crypto/rand"
	"net/http"
	"time"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// The caller holds the account lock until the password and all sessions commit.
func replacePassword(tx *gorm.DB, account *authAccount, password string) error {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	if err := tx.Model(account).Update("password_hash", string(hash)).Error; err != nil {
		return err
	}
	return tx.Where("user_id = ?", account.ID).Delete(&authSession{}).Error
}

func (s *authService) reset(w http.ResponseWriter, r *http.Request) {
	in := s.readCodeInput(w, r)
	if in == nil {
		return
	}
	var reset bool
	err := s.db.WithContext(r.Context()).Transaction(func(tx *gorm.DB) error {
		var a authAccount
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("email = ?", in.Email).Find(&a).Error; err != nil {
			return err
		}
		if a.ID == 0 {
			return nil
		}
		ok, err := consumeCode(tx, resetCode, in)
		if err != nil || !ok {
			return err
		}
		reset = true
		return replacePassword(tx, &a, in.Password)
	})
	if authDBError(w, err) {
		return
	}
	if !reset {
		fail(w, 400, invalidCode)
		return
	}
	writeJSON(w, 200, map[string]bool{"ok": true})
}

func (s *authService) password(w http.ResponseWriter, r *http.Request) {
	user, err := s.sessionUser(r)
	if authDBError(w, err) {
		return
	}
	if user == nil {
		fail(w, 401, "请先登录")
		return
	}
	var in struct {
		CurrentPassword string `json:"currentPassword"`
		Password        string `json:"password"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !validPassword(in.Password) {
		fail(w, 400, "新密码长度应为 8–72 字节")
		return
	}
	if !s.allowIP(w, r, 30) || !s.allow(w, r, "password:"+user.Email, 10, 10*time.Minute) {
		return
	}
	cookie, _ := r.Cookie(s.cookie("").Name)
	token := rand.Text()
	var a authAccount
	var active, verified bool
	err = s.db.WithContext(r.Context()).Transaction(func(tx *gorm.DB) error {
		lock := clause.Locking{Strength: "UPDATE"}
		if err := tx.Clauses(lock).Where("id = ?", user.ID).Find(&a).Error; err != nil || a.ID == 0 {
			return err
		}
		// Recheck after locking: a concurrent logout or reset may have revoked it.
		var session authSession
		if err := tx.Clauses(lock).Where("token_hash = ? AND user_id = ?", authDigest(cookie.Value), a.ID).Find(&session).Error; err != nil {
			return err
		}
		active = session.ExpiresAt > time.Now().Unix()
		if !active || !validPassword(in.CurrentPassword) || bcrypt.CompareHashAndPassword([]byte(a.PasswordHash), []byte(in.CurrentPassword)) != nil {
			return nil
		}
		verified = true
		// Invalidate any outstanding reset code as well as the old sessions.
		if err := tx.Where("email = ?", a.Email).Delete(&authResetCode{}).Error; err != nil {
			return err
		}
		if err := replacePassword(tx, &a, in.Password); err != nil {
			return err
		}
		return createAuthSession(tx, a.ID, token)
	})
	if authDBError(w, err) {
		return
	}
	if !active {
		fail(w, 401, "请先登录")
		return
	}
	if !verified {
		fail(w, 400, "当前密码错误")
		return
	}
	s.signedIn(w, a.User, token)
}
