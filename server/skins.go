package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image/png"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Only metadata is serializable. The normalized project never goes to a shared viewer.
type Skin struct {
	IsDefault  bool      `gorm:"not null;default:false;index" json:"isDefault"`
	PresetKey  *string   `gorm:"size:8;uniqueIndex" json:"key,omitempty"`
	Tone       string    `gorm:"size:12" json:"tone,omitempty"`
	ID         uint      `json:"id"`
	OwnerID    uint      `gorm:"index;not null" json:"ownerId"`
	Name       string    `gorm:"size:100;not null" json:"name"`
	Model      string    `gorm:"size:10" json:"model"`
	CreatedAt  time.Time `json:"createdAt"`
	ShareToken *string   `gorm:"type:varbinary(64);uniqueIndex" json:"shareToken"`
	Pack       string    `gorm:"type:mediumtext;not null" json:"-"`
	Cover      []byte    `gorm:"type:mediumblob;not null" json:"-"`
	Angles     string    `gorm:"type:mediumtext;not null" json:"-"`
}

type project struct {
	Schema    string  `json:"schema"`
	Name      string  `json:"projectName"`
	Plaque    string  `json:"plaqueText"`
	Model     string  `json:"modelType"`
	Scale     float64 `json:"scalePxCm"`
	Thickness int     `json:"boardThickMm"`
	Minimum   int     `json:"minReliefPixels"`
	Depth     string  `json:"reliefDepth"`
	Outer     string  `json:"outerMode"`
	Eyes      struct {
		X0 int `json:"x0"`
		Y0 int `json:"y0"`
		X1 int `json:"x1"`
		Y1 int `json:"y1"`
	} `json:"eyeProtectRect"`
	Notes string `json:"craftNotes"`
	Image string `json:"skinDataUrl"`
}

const pngPrefix = "data:image/png;base64,"

func checkedPNG(value string, width, height int) []byte {
	encoded, ok := strings.CutPrefix(value, pngPrefix)
	if !ok || len(encoded) > width*height*3+32768 {
		return nil
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width != width || config.Height != height {
		return nil
	}
	if _, err = png.Decode(bytes.NewReader(data)); err != nil {
		return nil
	}
	return data
}
func validName(name string) bool {
	return name != "" && utf8.RuneCountInString(name) <= 100
}
func (p project) valid() bool {
	e := p.Eyes
	return p.Schema == "kt-skin-package/v1" && (p.Model == "alex" || p.Model == "steve") &&
		(p.Scale == 1 || p.Scale == 1.5) && (p.Thickness == 3 || p.Thickness == 5 || p.Thickness == 8) &&
		p.Minimum >= 1 && p.Minimum <= 4096 && (p.Depth == "standard" || p.Depth == "sculpted") &&
		(p.Outer == "relief" || p.Outer == "merged" || p.Outer == "inner") &&
		e.X0 >= 0 && e.X0 <= e.X1 && e.X1 < 8 && e.Y0 >= 0 && e.Y0 <= e.Y1 && e.Y1 < 8 &&
		len(p.Plaque) <= 512 && len(p.Notes) <= 16384 && checkedPNG(p.Image, 64, 64) != nil
}

func (a *app) skinRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/shared/{token}", a.shared)
	mux.HandleFunc("GET /api/shared/{token}/studio", a.sharedStudio)
	mux.HandleFunc("GET /api/defaults", a.skins)
	mux.HandleFunc("GET /api/defaults/{id}", a.skins)
	mux.HandleFunc("GET /api/defaults/{id}/cover", a.skins)
	mux.HandleFunc("/api/skins", a.skins)
	mux.HandleFunc("/api/skins/{id}", a.skins)
	mux.HandleFunc("GET /api/skins/{id}/cover", a.skins)
	mux.HandleFunc("POST /api/skins/{id}/share", a.skins)
	mux.HandleFunc("DELETE /api/skins/{id}/share", a.skins)
}
func dbError(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		fail(w, 404, "皮肤不存在或分享已失效")
	} else {
		fail(w, 500, "数据库操作失败，请重试")
	}
	return true
}
func (a *app) skins(w http.ResponseWriter, r *http.Request) {
	public := strings.HasPrefix(r.URL.Path, "/api/defaults")
	db := a.db.WithContext(r.Context()).Model(&Skin{})
	var user *User
	if public {
		db = db.Where("is_default = ?", true)
	} else {
		user = a.auth.current(r)
		if user == nil {
			fail(w, 401, "请先登录")
			return
		}
		if user.Role != "admin" && r.Method == "GET" && r.URL.Path == "/api/skins" && r.URL.Query().Get("catalog") == "1" {
			db = db.Where("(owner_id = ? OR is_default = ?)", user.ID, true)
		} else if user.Role != "admin" || r.URL.Query().Get("mine") == "1" {
			db = db.Where("owner_id = ? AND is_default = ?", user.ID, false)
		}
	}
	if r.PathValue("id") == "" {
		switch r.Method {
		case "GET":
			listSkins(w, r, db, user)
		case "POST":
			a.upload(w, r, user)
		default:
			fail(w, 405, "不支持的操作")
		}
		return
	}
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil || id == 0 {
		fail(w, 404, "找不到皮肤")
		return
	}
	db = db.Where("id = ?", id)
	if strings.HasSuffix(r.URL.Path, "/cover") {
		var skin Skin
		if dbError(w, db.Select("cover").Take(&skin).Error) {
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Write(skin.Cover)
		return
	}
	if strings.HasSuffix(r.URL.Path, "/share") {
		// Two open tabs can both request the first link. Reuse it until explicitly revoked.
		var token *string
		err := db.Transaction(func(tx *gorm.DB) error {
			var skin Skin
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id", "share_token").Take(&skin).Error; err != nil {
				return err
			}
			if r.Method == "POST" {
				if skin.ShareToken != nil {
					token = skin.ShareToken
					return nil
				}
				value := rand.Text()
				token = &value
			}
			return tx.Model(&skin).Update("share_token", token).Error
		})
		if dbError(w, err) {
			return
		}
		writeJSON(w, 200, map[string]any{"shareToken": token})
		return
	}
	switch r.Method {
	case "GET":
		var skin Skin
		if dbError(w, db.Select("id", "name", "model", "pack", "is_default").Take(&skin).Error) {
			return
		}
		var p project
		if json.Unmarshal([]byte(skin.Pack), &p) != nil {
			fail(w, 500, "项目数据有误")
			return
		}
		p.Name = skin.Name
		writeJSON(w, 200, map[string]any{"skin": skin, "pack": p})
	case "PUT":
		var input struct {
			skinInput
			IsDefault *bool `json:"isDefault"`
		}
		if !decode(w, r, &input) {
			return
		}
		if input.IsDefault != nil && user.Role != "admin" {
			fail(w, 403, "只有管理员可以修改公开默认状态")
			return
		}
		replacement, err := input.record()
		if err != nil {
			fail(w, 400, err.Error())
			return
		}
		var existing Skin
		if dbError(w, db.Session(&gorm.Session{}).Select("id").Take(&existing).Error) {
			return
		}
		cols := []string{"name", "model", "pack", "cover", "angles"}
		if input.IsDefault != nil {
			replacement.IsDefault = *input.IsDefault
			cols = append(cols, "is_default")
		}
		if dbError(w, db.Select(cols).Updates(&replacement).Error) {
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	case "PATCH":
		var in struct {
			Name      string `json:"name"`
			IsDefault *bool  `json:"isDefault"`
		}
		if !decode(w, r, &in) {
			return
		}
		name := strings.TrimSpace(in.Name)
		changes := map[string]any{"name": name}
		if !validName(name) {
			fail(w, 400, "请输入 1–100 字的皮肤名称")
			return
		}
		if in.IsDefault != nil {
			if user.Role != "admin" {
				fail(w, 403, "只有管理员可以修改公开默认状态")
				return
			}
			changes["is_default"] = *in.IsDefault
		}
		var skin Skin
		if dbError(w, db.Session(&gorm.Session{}).Select("id").Take(&skin).Error) {
			return
		}
		if dbError(w, db.Updates(changes).Error) {
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	case "DELETE":
		result := db.Delete(&Skin{})
		if dbError(w, result.Error) {
			return
		}
		if result.RowsAffected == 0 {
			fail(w, 404, "找不到皮肤")
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	default:
		fail(w, 405, "不支持的操作")
	}
}

func listSkins(w http.ResponseWriter, r *http.Request, db *gorm.DB, user *User) {
	const limit = 12
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q != "" {
		db = db.Where("LOCATE(?, name)>0", q)
	}
	if model := r.URL.Query().Get("model"); model == "alex" || model == "steve" {
		db = db.Where("model = ?", model)
	}
	if user != nil && r.URL.Query().Get("catalog") != "1" && r.URL.Query().Get("shared") == "1" {
		db = db.Where("share_token IS NOT NULL")
	}
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page < 1 || page > 1000000 {
		page = 1
	}
	if r.URL.Query().Get("defaults") == "1" {
		db = db.Where("is_default = ?", true)
	}
	if key := r.URL.Query().Get("key"); key != "" {
		db = db.Where("preset_key = ?", key)
	}
	var total int64
	if dbError(w, db.Session(&gorm.Session{}).Count(&total).Error) {
		return
	}
	var items []Skin
	if dbError(w, db.Omit("pack", "cover", "angles").Order("is_default ASC, id DESC").Offset((page-1)*limit).Limit(limit).Find(&items).Error) {
		return
	}
	if user == nil || user.Role != "admin" {
		for i := range items {
			if items[i].IsDefault {
				items[i].ShareToken = nil
				items[i].OwnerID = 0
			}
		}
	}
	writeJSON(w, 200, map[string]any{"items": items, "total": total, "pageSize": limit})
}

type skinInput struct {
	Pack  project  `json:"pack"`
	Views []string `json:"views"`
}

func (in skinInput) record() (Skin, error) {
	p := in.Pack
	p.Name = strings.TrimSpace(p.Name)
	if !validName(p.Name) || !p.valid() || len(in.Views) != 4 {
		return Skin{}, errors.New("无效的皮肤包，请检查名称、图片和工艺参数")
	}
	var cover []byte
	for i, v := range in.Views {
		data := checkedPNG(v, 480, 560)
		if data == nil {
			return Skin{}, errors.New("3D 截图无效")
		}
		if i == 0 {
			cover = data
		}
	}
	pack, _ := json.Marshal(p)
	angles, _ := json.Marshal(in.Views[1:])
	return Skin{Name: p.Name, Model: p.Model, Pack: string(pack), Cover: cover, Angles: string(angles)}, nil
}
func (a *app) upload(w http.ResponseWriter, r *http.Request, user *User) {
	var input struct {
		skinInput
		IsDefault bool `json:"isDefault"`
	}
	if !decode(w, r, &input) {
		return
	}
	if input.IsDefault && user.Role != "admin" {
		fail(w, 403, "只有管理员可以新增默认皮肤")
		return
	}
	skin, err := input.record()
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	skin.IsDefault = input.IsDefault
	skin.OwnerID = user.ID
	if dbError(w, a.db.WithContext(r.Context()).Create(&skin).Error) {
		return
	}
	writeJSON(w, 201, skin)
}

func (a *app) shared(w http.ResponseWriter, r *http.Request) {
	var skin Skin
	if dbError(w, a.db.WithContext(r.Context()).Select("name", "model", "cover", "angles").Where("share_token = ?", r.PathValue("token")).Take(&skin).Error) {
		return
	}
	views := []string{pngPrefix + base64.StdEncoding.EncodeToString(skin.Cover)}
	var angles []string
	if json.Unmarshal([]byte(skin.Angles), &angles) != nil {
		fail(w, 500, "预览不可用")
		return
	}
	writeJSON(w, 200, map[string]any{"name": skin.Name, "model": skin.Model, "views": append(views, angles...)})
}

func (a *app) sharedStudio(w http.ResponseWriter, r *http.Request) {
	var skin Skin
	if dbError(w, a.db.WithContext(r.Context()).Select("name", "pack").Where("share_token = ?", r.PathValue("token")).Take(&skin).Error) {
		return
	}
	var p project
	if json.Unmarshal([]byte(skin.Pack), &p) != nil {
		fail(w, 500, "项目数据有误")
		return
	}
	p.Name = skin.Name
	writeJSON(w, 200, map[string]any{"pack": p})
}
