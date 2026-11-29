# One time setup for drawing AI pets on your own NVIDIA GPU (Windows).
# Run from the pixpaw folder:
#   powershell -ExecutionPolicy Bypass -File ai\setup-gpu.ps1
# Makes a .venv in this folder with PyTorch (CUDA 12.8, needed for RTX 50 series) and the generator's
# packages, then downloads the model (about 16GB) so your first pet doesn't wait on it.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

function Find-Python {
  foreach ($cmd in @(@("py", "-3.12"), @("py", "-3.11"), @("py", "-3"), @("python"))) {
    try {
      $exe = $cmd[0]; $rest = @($cmd | Select-Object -Skip 1)
      $v = & $exe @rest -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
      if ($LASTEXITCODE -eq 0 -and $v) {
        $maj, $min = $v.Trim().Split(".") | ForEach-Object { [int]$_ }
        if ($maj -eq 3 -and $min -ge 10 -and $min -le 13) { return ,$cmd }
      }
    } catch {}
  }
  return $null
}

Write-Host "1/5 Checking your GPU..." -ForegroundColor Cyan
try { nvidia-smi --query-gpu=name,memory.total --format=csv,noheader } catch {
  throw "nvidia-smi not found. Install the latest NVIDIA driver first."
}

Write-Host "2/5 Finding Python 3.10 to 3.13..." -ForegroundColor Cyan
$py = Find-Python
if (-not $py) { throw "Python 3.10 to 3.13 not found. Install Python 3.12 from python.org (tick 'Add to PATH'), then run this again." }
$pyExe = $py[0]; $pyArgs = @($py | Select-Object -Skip 1)

if (-not (Test-Path ".venv\Scripts\python.exe")) {
  Write-Host "3/5 Creating .venv..." -ForegroundColor Cyan
  & $pyExe @pyArgs -m venv .venv
} else { Write-Host "3/5 .venv already exists" -ForegroundColor Cyan }
$venv = ".venv\Scripts\python.exe"
& $venv -m pip install --upgrade pip --quiet

Write-Host "4/5 Installing PyTorch (CUDA 12.8) and the generator's packages (a few GB, takes a while)..." -ForegroundColor Cyan
& $venv -m pip install torch --index-url https://download.pytorch.org/whl/cu128
if ($LASTEXITCODE -ne 0) { throw "PyTorch install failed." }
& $venv -m pip install -r ai\requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Package install failed." }
& $venv -c "import torch; assert torch.cuda.is_available(), 'CUDA not available'; print('PyTorch sees:', torch.cuda.get_device_name(0))"
if ($LASTEXITCODE -ne 0) { throw "PyTorch can't see your GPU. Update your NVIDIA driver and run this again." }

Write-Host "5/5 Downloading FLUX.2 klein 4B (about 16GB, one time)..." -ForegroundColor Cyan
& $venv -c "from huggingface_hub import snapshot_download; snapshot_download('black-forest-labs/FLUX.2-klein-4B')"
if ($LASTEXITCODE -ne 0) { throw "Model download failed. Check your connection and run this again (it resumes)." }

Write-Host ""
Write-Host "All set! In Pixpaw: right click the pet > AI settings > Draw with my NVIDIA GPU," -ForegroundColor Green
Write-Host "then right click > New AI pet from photo." -ForegroundColor Green
