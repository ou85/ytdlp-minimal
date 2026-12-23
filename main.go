package main

import (
	"embed"
	"github.com/wailsapp/wails/v3/pkg/application"
	"log"
	"os"
	"path/filepath"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	exe, err := os.Executable()
	if err != nil {
		log.Fatal(err)
	}
	base := filepath.Dir(exe)
	for _, dir := range []string{"Downloads", "data/config", "data/logs", "data/tools"} {
		if err := os.MkdirAll(filepath.Join(base, dir), 0755); err != nil {
			log.Fatal(err)
		}
	}
	if err := rotateLogs(base, ""); err != nil {
		log.Printf("log rotation: %v", err)
	}
	app := application.New(application.Options{
		Name:        "YTDLP Minimal",
		Description: "Minimal yt-dlp desktop client",
		Services:    []application.Service{application.NewService(&AppService{base: base})},
		Assets:      application.AssetOptions{Handler: application.BundledAssetFileServer(assets)},
	})
	app.Window.NewWithOptions(application.WebviewWindowOptions{Title: "YTDLP Minimal", Width: 720, Height: 480})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
