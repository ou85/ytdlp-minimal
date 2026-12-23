package main

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
)

type AppService struct {
	base     string
	mu       sync.Mutex
	download DownloadStatus
}

type Status struct {
	Version string `json:"version"`
	YTDLP   bool   `json:"ytdlp"`
	FFmpeg  bool   `json:"ffmpeg"`
	FFprobe bool   `json:"ffprobe"`
}

type DownloadStatus struct {
	State   string `json:"state"`
	Output  string `json:"output"`
	Error   string `json:"error"`
	LogFile string `json:"logFile"`
}

func (s *AppService) GetStatus() Status {
	exists := func(name string) bool {
		f, err := os.Stat(filepath.Join(s.base, "data", "tools", name))
		return err == nil && f.Mode().IsRegular()
	}
	return Status{Version: "0.1.0", YTDLP: exists("yt-dlp.exe"), FFmpeg: exists("ffmpeg.exe"), FFprobe: exists("ffprobe.exe")}
}

func (s *AppService) GetDownloadStatus() DownloadStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	result := s.download
	if result.State == "" {
		result.State = "idle"
	}
	result.Output = strings.ToValidUTF8(result.Output, "�")
	return result
}

func (s *AppService) StartDownload(rawURL string) error {
	rawURL = strings.TrimSpace(rawURL)
	u, err := url.Parse(rawURL)
	if err != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return errors.New("enter a valid HTTP or HTTPS video URL")
	}
	tools := s.GetStatus()
	if !tools.YTDLP || !tools.FFmpeg || !tools.FFprobe {
		return errors.New("yt-dlp.exe, ffmpeg.exe and ffprobe.exe are required in data/tools")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.download.State == "running" {
		return errors.New("a download is already running")
	}
	downloads := filepath.Join(s.base, "Downloads")
	logs := filepath.Join(s.base, "data", "logs")
	for _, dir := range []string{downloads, logs} {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return err
		}
	}
	logFile, err := os.CreateTemp(logs, "download-*.log")
	if err != nil {
		return err
	}
	s.download = DownloadStatus{State: "running", LogFile: logFile.Name()}
	go s.runDownload(rawURL, downloads, logFile)
	return nil
}

type downloadWriter struct{ service *AppService }

func (w *downloadWriter) Write(p []byte) (int, error) {
	s := w.service
	s.mu.Lock()
	defer s.mu.Unlock()
	s.download.Output += string(p)
	const tailLimit = 16 * 1024
	if len(s.download.Output) > tailLimit {
		s.download.Output = s.download.Output[len(s.download.Output)-tailLimit:]
	}
	return len(p), nil
}

func (s *AppService) runDownload(videoURL, downloads string, logFile *os.File) {
	tools := filepath.Join(s.base, "data", "tools")
	cmd := exec.Command(filepath.Join(tools, "yt-dlp.exe"),
		"--ignore-config", "--no-playlist", "--newline", "--windows-filenames", "--no-overwrites",
		"--ffmpeg-location", tools,
		"--paths", downloads,
		"--output", "%(title).150B [%(id)s].%(ext)s",
		"--", videoURL,
	)
	cmd.Dir = downloads
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	writer := io.MultiWriter(&downloadWriter{service: s}, logFile)
	cmd.Stdout, cmd.Stderr = writer, writer
	err := cmd.Run()
	closeErr := logFile.Close()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err != nil {
		s.download.State = "failed"
		s.download.Error = fmt.Sprintf("yt-dlp: %v", err)
	} else if closeErr != nil {
		s.download.State = "failed"
		s.download.Error = fmt.Sprintf("log: %v", closeErr)
	} else {
		s.download.State = "done"
	}
}
