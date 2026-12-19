package main

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

//go:embed presets.json
var presetManifest []byte

// A separate migration marker prevents deleted examples from reappearing on restart.
type librarySeed struct {
	Version uint `gorm:"primaryKey;autoIncrement:false"`
	Done    bool
}

func initLibrary(db *gorm.DB) error {
	if err := db.AutoMigrate(&Skin{}, &librarySeed{}); err != nil {
		return err
	}
	var examples []struct{ Key, Name, Tone string }
	if err := json.Unmarshal(presetManifest, &examples); err != nil {
		return err
	}
	dir := "../dist"
	if _, err := os.Stat(filepath.Join(dir, "skin.png")); os.IsNotExist(err) {
		dir = "../public"
	}
	return db.Transaction(func(tx *gorm.DB) error {
		marker := librarySeed{Version: 1}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&marker).Error; err != nil {
			return err
		}
		// Serialize concurrent first boots and distinguish an empty library from a fresh one.
		var state librarySeed
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&state, 1).Error; err != nil {
			return err
		}
		if state.Done {
			return nil
		}
		for i := len(examples) - 1; i >= 0; i-- {
			ex := examples[i]
			base := "skins/" + ex.Key
			src, cover, model := base+".png", base+"-cover.png", "steve"
			if ex.Key == "00" {
				base, src, cover, model = "moon", "skin.png", "moon-0.png", "alex"
			}
			var input skinInput
			input.Pack = project{Schema: "kt-skin-package/v1", Name: ex.Name, Model: model, Scale: 1, Thickness: 5, Minimum: 1, Depth: "standard", Outer: "relief"}
			// Leave eyeProtectRect unset so bangs/accessories over eyes are preserved.
			for j, file := range []string{src, cover, base + "-1.png", base + "-2.png", base + "-3.png"} {
				data, err := os.ReadFile(filepath.Join(dir, file))
				if err != nil {
					return err
				}
				url := pngPrefix + base64.StdEncoding.EncodeToString(data)
				if j == 0 {
					input.Pack.Image = url
				} else {
					input.Views = append(input.Views, url)
				}
			}
			skin, err := input.record()
			if err != nil {
				return fmt.Errorf("默认皮肤 %s: %w", ex.Name, err)
			}
			skin.IsDefault, skin.PresetKey, skin.Tone = true, &ex.Key, ex.Tone
			if err := tx.Create(&skin).Error; err != nil {
				return err
			}
		}
		return tx.Model(&state).Update("done", true).Error
	})
}
