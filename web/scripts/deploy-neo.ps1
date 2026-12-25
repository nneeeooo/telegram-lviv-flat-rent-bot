$ErrorActionPreference = "Stop"

$WebDir = Split-Path -Parent $PSScriptRoot
Push-Location $WebDir
try {
  Write-Host "1/4 Building Next.js standalone on Windows..."
  bun run build
  if ($LASTEXITCODE -ne 0) { throw "bun run build failed" }

  $StageDir = Join-Path $env:TEMP ("flats-stage-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
  $TarPath = "$StageDir.tar.gz"
  New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

  try {
    Copy-Item ".next\standalone" (Join-Path $StageDir "standalone") -Recurse
    Copy-Item ".next\static" (Join-Path $StageDir "static") -Recurse
    Copy-Item "public" (Join-Path $StageDir "public") -Recurse
    Copy-Item "Containerfile.prebuilt" (Join-Path $StageDir "Containerfile.prebuilt")

    Write-Host "2/4 Packing and uploading prebuilt bundle to neo..."
    tar -czf $TarPath -C $StageDir .
    if ($LASTEXITCODE -ne 0) { throw "tar failed" }

    C:\Windows\System32\OpenSSH\scp.exe -o BatchMode=yes $TarPath "neo@192.168.121.135:/tmp/flats-prebuilt.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw "scp failed" }

    $RemoteScript = @'
set -euo pipefail
D=$(mktemp -d ~/build-flats-pre-XXXX)
trap 'podman unshare rm -rf "$D" 2>/dev/null || rm -rf "$D"; rm -f /tmp/flats-prebuilt.tar.gz' EXIT
tar -xzf /tmp/flats-prebuilt.tar.gz -C "$D"
if podman image exists localhost/flats-web:latest 2>/dev/null; then
  podman tag localhost/flats-web:latest localhost/flats-web:prev
fi
podman build -q -t localhost/flats-web:latest -f "$D/Containerfile.prebuilt" "$D"

QUADLET="$HOME/.config/containers/systemd/flats-web.container"
QUADLET_CHANGED=0
if [ -f "$QUADLET" ]; then
  if ! grep -q '^Environment=AGY_RUNNER_URL=' "$QUADLET"; then
    sed -i '/^EnvironmentFile=/a Environment=AGY_RUNNER_URL=http://agy-runner:8080' "$QUADLET"
    QUADLET_CHANGED=1
  fi
  if ! grep -q '^Secret=agy-runner-token,' "$QUADLET"; then
    sed -i '/^Secret=flats-ingest-token,/a Secret=agy-runner-token,type=env,target=AGY_RUNNER_TOKEN' "$QUADLET"
    QUADLET_CHANGED=1
  fi
fi
if [ "$QUADLET_CHANGED" -eq 1 ]; then
  systemctl --user daemon-reload
fi

systemctl --user restart flats-web.service
for i in $(seq 1 20); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8095/login || true)" = "200" ]; then
    break
  fi
  sleep 1
done
echo "Service: $(systemctl --user is-active flats-web.service)"
echo "Login HTTP: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8095/login)"
echo "Worker HTTP: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8095/maplibre-gl-worker.mjs)"
TOK=$(podman exec flats-web printenv INGEST_TOKEN)
echo "LUN sync: $(curl -s -X POST http://127.0.0.1:8095/api/sync/lun -H "Authorization: Bearer $TOK")"
echo "Agy chat remake: $(curl -s --max-time 60 -X POST "http://127.0.0.1:8095/api/ai-queue/reset-chat?init=1" -H "Authorization: Bearer $TOK")"
'@
    $RemoteScriptLf = $RemoteScript -replace "`r`n", "`n"
    $LocalSh = Join-Path $StageDir "remote.sh"
    [System.IO.File]::WriteAllText($LocalSh, $RemoteScriptLf, [System.Text.UTF8Encoding]::new($false))
    C:\Windows\System32\OpenSSH\scp.exe -o BatchMode=yes $LocalSh "neo@192.168.121.135:/tmp/flats-remote.sh"
    if ($LASTEXITCODE -ne 0) { throw "scp remote.sh failed" }

    Write-Host "3/4 Building runtime image and restarting flats-web on neo..."
    C:\Windows\System32\OpenSSH\ssh.exe -o BatchMode=yes neo@192.168.121.135 "bash /tmp/flats-remote.sh; rm -f /tmp/flats-remote.sh"
    if ($LASTEXITCODE -ne 0) { throw "ssh deploy failed" }
  } finally {
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $StageDir
    Remove-Item -Force -ErrorAction SilentlyContinue $TarPath
  }
} finally {
  Pop-Location
}
Write-Host "4/4 Done!"
