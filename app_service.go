package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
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
	Operation string `json:"operation"`
	State     string `json:"state"`
	Output    string `json:"output"`
	Error     string `json:"error"`
	LogFile   string `json:"logFile"`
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
	result.Output = strings.ToValidUTF8(result.Output, "・ｽ")
	return result
}

// GetYTDLPVersion reads the actual executable version, not the app version.
func (s *AppService) GetYTDLPVersion() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.download.State == "running" {
		return "", errors.New("yt-dlp is busy")
	}
	return s.readYTDLPVersion()
}

func (s *AppService) readYTDLPVersion() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	tools := filepath.Join(s.base, "data", "tools")
	cmd := exec.CommandContext(ctx, filepath.Join(tools, "yt-dlp.exe"), "--ignore-config", "--version")
	cmd.Dir = tools
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.WaitDelay = time.Second
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("read yt-dlp version: %w", err)
	}
	version := strings.TrimSpace(string(out))
	if version == "" {
		return "", errors.New("yt-dlp returned an empty version")
	}
	return version, nil
}

// StartUpdate invokes the executable's own updater on its current release channel.
func (s *AppService) StartUpdate() error {
	if !s.GetStatus().YTDLP {
		return errors.New("yt-dlp.exe was not found in data/tools")
	}
	tools := filepath.Join(s.base, "data", "tools")
	cmd := exec.Command(filepath.Join(tools, "yt-dlp.exe"), "--ignore-config", "--update")
	cmd.Dir = tools
	return s.startJob("update", cmd)
}

func (s *AppService) StartDownload(rawURL, quality, format string) error {
	rawURL = strings.TrimSpace(rawURL)
	u, err := url.Parse(rawURL)
	if err != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return errors.New("enter a valid HTTP or HTTPS video URL")
	}
	options, err := downloadOptions(quality, format)
	if err != nil {
		return err
	}
	tools := s.GetStatus()
	if !tools.YTDLP || !tools.FFmpeg || !tools.FFprobe {
		return errors.New("yt-dlp.exe, ffmpeg.exe and ffprobe.exe are required in data/tools")
	}
	downloads := filepath.Join(s.base, "Downloads")
	if err := os.MkdirAll(downloads, 0755); err != nil {
		return err
	}
	toolsDir := filepath.Join(s.base, "data", "tools")
	args := []string{
		"--ignore-config", "--no-playlist", "--newline", "--windows-filenames", "--no-overwrites",
		"--ffmpeg-location", toolsDir,
		"--paths", downloads,
	}
	args = append(args, options...)
	args = append(args, "--", rawURL)
	cmd := exec.Command(filepath.Join(toolsDir, "yt-dlp.exe"), args...)
	cmd.Dir = downloads
	return s.startJob("download", cmd)
}

func (s *AppService) startJob(operation string, cmd *exec.Cmd) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.download.State == "running" {
		return errors.New("another yt-dlp operation is already running")
	}
	logs := filepath.Join(s.base, "data", "logs")
	if err := os.MkdirAll(logs, 0755); err != nil {
		return err
	}
	logFile, err := os.CreateTemp(logs, operation+"-*.log")
	if err != nil {
		return err
	}
	s.download = DownloadStatus{Operation: operation, State: "running", LogFile: logFile.Name()}
	go s.runJob(operation, cmd, logFile)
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

func (s *AppService) runJob(operation string, cmd *exec.Cmd, logFile *os.File) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	writer := io.MultiWriter(&downloadWriter{service: s}, logFile)
	cmd.Stdout, cmd.Stderr = writer, writer
	err := cmd.Run()
	if err == nil && operation == "update" {
		version, versionErr := s.readYTDLPVersion()
		if versionErr != nil {
			err = fmt.Errorf("update finished but version verification failed: %w", versionErr)
		} else {
			_, err = fmt.Fprintf(writer, "\nInstalled yt-dlp version: %s\n", version)
		}
	}
	closeErr := logFile.Close()
	s.mu.Lock()
	defer s.mu.Unlock()
	active := ""
	if closeErr != nil {
		active = filepath.Base(logFile.Name())
	}
	if rotationErr := rotateLogs(s.base, active); rotationErr != nil {
		log.Printf("log rotation: %v", rotationErr)
	}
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
