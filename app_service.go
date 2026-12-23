package main

import (
 "os"
 "path/filepath"
)

type AppService struct { base string }

type Status struct {
 Version string `json:"version"`
 YTDLP bool `json:"ytdlp"`
 FFmpeg bool `json:"ffmpeg"`
 FFprobe bool `json:"ffprobe"`
}

func (s *AppService) GetStatus() Status {
 exists := func(name string) bool {
  f, err := os.Stat(filepath.Join(s.base,"data","tools",name))
  return err == nil && !f.IsDir()
 }
 return Status{Version:"0.1.0",YTDLP:exists("yt-dlp.exe"),FFmpeg:exists("ffmpeg.exe"),FFprobe:exists("ffprobe.exe")}
}
