package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"

	"gorm.io/gorm"
)

func testDB(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("set TEST_MYSQL_DSN to a dedicated *_test database")
	}
	db, err := connect(dsn)
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := db.DB()
	t.Cleanup(func() { pool.Close() })
	var name string
	if err := db.Raw("SELECT DATABASE()").Scan(&name).Error; err != nil || !strings.HasSuffix(name, "_test") {
		t.Fatal("requires a dedicated *_test database")
	}
	return db
}

func TestLibrary(t *testing.T) {
	db := testDB(t)
	auth, err := newAuthService(db, false, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&Skin{}); err != nil {
		t.Fatal(err)
	}
	h := (&app{db, auth}).handler()
	session := func(role string) *http.Cookie {
		account := authAccount{User: User{Email: rand.Text() + "@example.test", Role: role}}
		if err := db.Create(&account).Error; err != nil {
			t.Fatal(err)
		}
		token := rand.Text()
		if err := createAuthSession(db, account.ID, token); err != nil {
			t.Fatal(err)
		}
		return auth.cookie(token)
	}
	owner, other, admin := session("user"), session("user"), session("admin")
	call := func(c *http.Cookie, method, path string, body any, status int) map[string]any {
		t.Helper()
		data, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(data))
		r.Header.Set("X-KT-Request", "1")
		if c != nil {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: HTTP %d want %d: %.150s", method, path, w.Code, status, w.Body.String())
		}
		result := map[string]any{}
		if !strings.HasSuffix(path, "/cover") {
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
		}
		return result
	}
	img := func(path string) string {
		data, err := os.ReadFile("../public/" + path + ".png")
		if err != nil {
			t.Fatal(err)
		}
		return pngPrefix + base64.StdEncoding.EncodeToString(data)
	}
	tag := rand.Text()
	const root = "/api/skins"
	call(nil, "GET", root, nil, 401)
	call(nil, "POST", root, nil, 401)
	call(owner, "POST", root, map[string]any{"ownerId": 1}, 400)
	input := map[string]any{"pack": project{Schema: "kt-skin-package/v1", Name: "测试" + tag, Model: "alex", Scale: 1, Thickness: 5, Minimum: 10, Depth: "sculpted", Outer: "relief", Image: img("skin")}, "views": []string{img("moon-0"), img("moon-1"), img("moon-2"), img("moon-3")}}
	result := call(owner, "POST", root, input, 201)
	path := root + "/" + strconv.Itoa(int(result["id"].(float64)))
	for cookie, expected := range map[*http.Cookie]float64{owner: 1, admin: 1, other: 0} {
		list := call(cookie, "GET", root+"?q="+tag, nil, 200)
		if list["total"] != expected {
			t.Fatalf("unexpected count %+v", list)
		}
	}
	call(other, "GET", path, nil, 404)
	call(other, "GET", path+"/cover", nil, 404)
	call(other, "DELETE", path, nil, 404)
	call(other, "PATCH", path, map[string]string{"name": "x"}, 404)
	call(other, "POST", path+"/share", nil, 404)
	call(owner, "GET", path+"/cover", nil, 200)
	call(admin, "PATCH", path, map[string]string{"name": "更名"}, 200)
	got := call(owner, "GET", path, nil, 200)
	if got["pack"].(map[string]any)["projectName"] != "更名" {
		t.Fatal("rename failed")
	}
	shared := "/api/shared/" + call(owner, "POST", path+"/share", nil, 200)["shareToken"].(string)
	if again := "/api/shared/" + call(owner, "POST", path+"/share", nil, 200)["shareToken"].(string); again != shared {
		t.Fatal("copying the link again must not invalidate the first link")
	}
	public := call(nil, "GET", shared, nil, 200)
	if len(public) != 3 || len(public["views"].([]any)) != 4 || public["name"] != "更名" {
		t.Fatal("unexpected shared fields")
	}
	call(nil, "GET", "/api/defaults/"+strconv.Itoa(int(result["id"].(float64))), nil, 404)
	call(other, "PUT", path, input, 404)
	call(owner, "PUT", path, input, 200)
	if call(nil, "GET", shared, nil, 200)["name"] != "测试"+tag {
		t.Fatal("share did not follow replacement")
	}
	call(owner, "DELETE", path+"/share", nil, 200)
	call(nil, "GET", shared, nil, 404)
	call(admin, "DELETE", path, nil, 200)
	call(owner, "GET", path, nil, 404)
	if err := initLibrary(db); err != nil {
		t.Fatal(err)
	}
	if err := initLibrary(db); err != nil {
		t.Fatal(err)
	}
	input["isDefault"] = true
	call(owner, "POST", root, input, 403)
	created := call(admin, "POST", root, input, 201)
	id := strconv.Itoa(int(created["id"].(float64)))
	path = root + "/" + id
	call(nil, "GET", "/api/defaults/"+id, nil, 200)
	call(owner, "PATCH", path, map[string]string{"name": "x"}, 404)
	call(owner, "DELETE", path, nil, 404)
	call(admin, "PATCH", path, map[string]string{"name": tag}, 200)
	call(admin, "POST", path+"/share", nil, 200)
	for _, tc := range []struct {
		c        *http.Cookie
		path     string
		canShare bool
	}{{nil, "/api/defaults?q=" + tag, false}, {owner, root + "?catalog=1&q=" + tag, false}, {admin, root + "?defaults=1&q=" + tag, true}} {
		list := call(tc.c, "GET", tc.path, nil, 200)
		if list["total"] != float64(1) {
			t.Fatal("default missing")
		}
		item := list["items"].([]any)[0].(map[string]any)
		if (item["shareToken"] != nil) != tc.canShare {
			t.Fatal("unexpected share visibility")
		}
	}
	call(admin, "DELETE", path, nil, 200)
	call(nil, "GET", "/api/defaults/"+id, nil, 404)
}
