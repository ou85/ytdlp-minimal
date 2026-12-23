# YTDLP Minimal

Desktop downloader for Windows 10/11 amd64. Requires Go 1.26.1,
Wails CLI 3.0.0 and the WebView2 Runtime. The embedded frontend uses
HTML, CSS and JavaScript with no Node.js build step.

```powershell
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0
$env:Path += ";$(go env GOPATH)\bin"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
.\release\YTDLP-Minimal.exe
```

Place `yt-dlp.exe`, `ffmpeg.exe` and `ffprobe.exe` in
`release/data/tools/`. The application keeps downloads, settings and logs
in `Downloads/`, `data/config/` and `data/logs/` next to the executable.

- `cmd/ytdlp/` contains the Windows entry point and linked `.syso` resources.
  The source icon and manifest are in `build/windows/`.
- `internal/app/` contains the service, FIFO queue, preferences and supporting packages.
- `frontend/` embeds `dist/`. The build script generates Wails bindings with
  `-b` under `frontend/dist/bindings/`. Regenerate these files instead of editing them.
- `tests/` contains Go unit and integration tests.

```powershell
$env:GOMAXPROCS = '2'
$env:GOFLAGS = '-p=1'
go fmt ./...
go vet ./...
go test ./...
```

Set `YTDLP_TEST_FFMPEG` to the absolute path of a local FFmpeg executable
to exercise cancellation of real FFmpeg in the queue integration test.
