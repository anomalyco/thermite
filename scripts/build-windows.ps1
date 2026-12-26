# Build, check, test, and smoke-test Thermite natively on Windows x64.
# Compatible with Windows PowerShell 5.1 and PowerShell 7+.
# Requires Node.js, Git, LLVM (clang + lld-link), MSVC C++ Build Tools, and the Windows SDK.
#
# Examples:
#   .\scripts\build-windows.ps1 -InstallToolchain -Check -Test -Smoke
#   .\scripts\build-windows.ps1 -Blood C:\path\to\blood.exe -Check -Test
[CmdletBinding()]
param(
    [string]$Blood = '',
    [string]$BloodArchive = '',
    [string]$BloodRepo = '',
    [string]$CacheDir = '',
    [string]$Output = '',
    [switch]$InstallToolchain,
    [switch]$Check,
    [switch]$Test,
    [switch]$Smoke,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$BloodVersion = '0.0.23'
$BloodZipName = "blood-$BloodVersion-windows-x86_64.zip"
$BloodZipSha256 = '5db3eb5c56217271f373b0000e5e6f8943a2eb22bf043af9d9da8aa95a2869dc'

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [string]$WorkingDirectory = ''
    )
    $prevEap = $ErrorActionPreference
    $pushed = $false
    try {
        if ($WorkingDirectory) {
            Push-Location -LiteralPath $WorkingDirectory
            $pushed = $true
        }
        $ErrorActionPreference = 'Continue'
        & $FilePath @Arguments
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
        if ($pushed) { Pop-Location }
    }
    if ($code -ne 0) {
        throw "$FilePath exited with code $code"
    }
}

function Invoke-CaptureText {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [string]$WorkingDirectory = ''
    )
    $prevEap = $ErrorActionPreference
    $pushed = $false
    try {
        if ($WorkingDirectory) {
            Push-Location -LiteralPath $WorkingDirectory
            $pushed = $true
        }
        $ErrorActionPreference = 'Continue'
        $out = & $FilePath @Arguments 2>&1 | Out-String
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
        if ($pushed) { Pop-Location }
    }
    if ($code -ne 0) {
        throw "$FilePath exited with code $code`n$out"
    }
    return $out.Trim()
}

function Invoke-CaptureBytes {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string]$ArgumentString,
        [string]$WorkingDirectory = ''
    )
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FilePath
    $psi.Arguments = $ArgumentString
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    if ($WorkingDirectory) { $psi.WorkingDirectory = $WorkingDirectory }
    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    [void]$proc.Start()
    $errTask = $proc.StandardError.ReadToEndAsync()
    $ms = New-Object System.IO.MemoryStream
    try {
        $proc.StandardOutput.BaseStream.CopyTo($ms)
        $proc.WaitForExit()
        $errText = $errTask.GetAwaiter().GetResult()
        if ($proc.ExitCode -ne 0) {
            throw "$FilePath $ArgumentString exited with code $($proc.ExitCode)`n$errText"
        }
        return ,$ms.ToArray()
    } finally {
        $ms.Dispose()
        $proc.Dispose()
    }
}

$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$bloodDir = Join-Path $root 'blood'
$lockPath = Join-Path $bloodDir 'vendor.lock.json'
$lock = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
$rev = [string]$lock.blood.commit
if ($rev -notmatch '^[a-f0-9]{40}$') {
    throw "Invalid blood commit in $lockPath"
}

$targetDir = Join-Path $root 'target'
$toolchainsDir = Join-Path $targetDir 'toolchains'
$pinnedDir = Join-Path $toolchainsDir $rev
$pinnedBin = Join-Path $pinnedDir 'bin'
$pinnedExe = Join-Path $pinnedBin 'blood.exe'
$pinnedShare = Join-Path $pinnedDir 'share'
$pinnedShareBlood = Join-Path $pinnedShare 'blood'
$pinnedStdStore = Join-Path $pinnedShareBlood 'std-store'
$pinnedSysroot = Join-Path $pinnedStdStore 'sysroot.k2'

if ($InstallToolchain) {
    New-Item -ItemType Directory -Force -Path $toolchainsDir | Out-Null
    $tmpInstall = Join-Path $targetDir ("blood-install-" + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $tmpInstall | Out-Null
    try {
        if (-not (Test-Path -LiteralPath $pinnedExe) -or -not (Test-Path -LiteralPath $pinnedSysroot)) {
            $archive = $BloodArchive
            if (-not $archive) {
                $archive = Join-Path $tmpInstall $BloodZipName
                $url = "https://github.com/anomalyco/blood/releases/download/v$BloodVersion/$BloodZipName"
                Write-Host "Downloading $url"
                $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
                if ($curl) {
                    Invoke-Checked -FilePath $curl.Source -Arguments @('--fail', '--location', '--retry', '3', '--max-time', '300', '-o', $archive, $url)
                } else {
                    $proto = [Net.SecurityProtocolType]::Tls12
                    if ([Enum]::IsDefined([Net.SecurityProtocolType], 'Tls13')) {
                        $proto = $proto -bor [Net.SecurityProtocolType]::Tls13
                    }
                    [Net.ServicePointManager]::SecurityProtocol = $proto
                    Invoke-WebRequest -Uri $url -OutFile $archive -UseBasicParsing
                }
            }
            $actual = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($actual -ne $BloodZipSha256) {
                throw "Blood archive checksum mismatch: expected $BloodZipSha256, got $actual"
            }
            $unpack = Join-Path $tmpInstall 'unpack'
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            [System.IO.Compression.ZipFile]::ExtractToDirectory($archive, $unpack)
            $uBin = Join-Path $unpack 'bin'
            $uExe = Join-Path $uBin 'blood.exe'
            $uShare = Join-Path $unpack 'share'
            $uShareBlood = Join-Path $uShare 'blood'
            $uStd = Join-Path $uShareBlood 'std-store'
            $uSys = Join-Path $uStd 'sysroot.k2'
            if (-not (Test-Path -LiteralPath $uExe) -or -not (Test-Path -LiteralPath $uSys)) {
                throw "Expected bin\blood.exe and share\blood\std-store\sysroot.k2 in $BloodZipName"
            }
            if (Test-Path -LiteralPath $pinnedDir) {
                Remove-Item -LiteralPath $pinnedDir -Recurse -Force
            }
            Move-Item -LiteralPath $unpack -Destination $pinnedDir
        }

        $repoPath = $BloodRepo
        if (-not $repoPath -and $env:BLOOD_REPO) {
            $repoPath = $env:BLOOD_REPO
        }
        if (-not $repoPath) {
            $repoPath = Join-Path $tmpInstall 'source'
            Invoke-Checked -FilePath 'git' -Arguments @('init', '-q', $repoPath)
            Invoke-Checked -FilePath 'git' -Arguments @('-C', $repoPath, 'fetch', '-q', '--depth=1', 'https://github.com/anomalyco/blood.git', $rev)
        }
        $prevBloodRepo = $env:BLOOD_REPO
        try {
            $env:BLOOD_REPO = $repoPath
            Invoke-Checked -FilePath 'node' -Arguments @('blood/scripts/vendor.mjs', '--restore', 'blood') -WorkingDirectory $root
        } finally {
            $env:BLOOD_REPO = $prevBloodRepo
        }
    } finally {
        if (Test-Path -LiteralPath $tmpInstall) {
            Remove-Item -LiteralPath $tmpInstall -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    if ($env:GITHUB_PATH) {
        Add-Content -LiteralPath $env:GITHUB_PATH -Value $pinnedBin -Encoding Ascii
    }
}

# Resolve blood.exe
$bloodExe = $Blood
if (-not $bloodExe) {
    if (Test-Path -LiteralPath $pinnedExe) {
        $bloodExe = $pinnedExe
    } else {
        $cmd = Get-Command blood.exe -ErrorAction SilentlyContinue
        if (-not $cmd) { $cmd = Get-Command blood -ErrorAction SilentlyContinue }
        if ($cmd) { $bloodExe = $cmd.Source }
    }
}
if (-not $bloodExe -or -not (Test-Path -LiteralPath $bloodExe)) {
    throw "Could not find blood.exe. Pass -InstallToolchain or -Blood <path> (see blood/CONTRIBUTING.md)."
}
$bloodExe = [System.IO.Path]::GetFullPath($bloodExe)
$verText = Invoke-CaptureText -FilePath $bloodExe -Arguments @('--version')
if (-not $verText.StartsWith("blood $BloodVersion (")) {
    throw "Expected Blood $BloodVersion, got: $verText"
}

# Resolve LLVM clang.exe and ensure lld-link.exe is on PATH.
if (-not $env:BLOOD_CC) {
    $clangCmd = Get-Command clang.exe -ErrorAction SilentlyContinue
    if ($clangCmd) {
        $env:BLOOD_CC = $clangCmd.Source
    } elseif (Test-Path -LiteralPath 'C:\Program Files\LLVM\bin\clang.exe') {
        $env:BLOOD_CC = 'C:\Program Files\LLVM\bin\clang.exe'
    } else {
        throw "Could not find clang.exe. Install LLVM 16+ or set BLOOD_CC."
    }
}
$llvmBin = Split-Path -Parent $env:BLOOD_CC
if ($llvmBin -and (($env:PATH -split ';') -notcontains $llvmBin)) {
    $env:PATH = "$llvmBin;$env:PATH"
}

# Keep Blood's cache and workspace store outside the checkout.
if (-not $CacheDir) {
    $CacheDir = Join-Path ([System.IO.Path]::GetTempPath()) 'thermite-blood-cache'
}
$CacheDir = [System.IO.Path]::GetFullPath($CacheDir)
$rootPrefix = $root.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
if ($CacheDir.Equals($root, [System.StringComparison]::OrdinalIgnoreCase) -or
    $CacheDir.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "CacheDir must be outside the repository checkout: $CacheDir"
}
$bloodCache = Join-Path $CacheDir 'cache'
$bloodStore = Join-Path $CacheDir 'store'
$bloodTmp = Join-Path $CacheDir 'tmp'
New-Item -ItemType Directory -Force -Path $bloodCache, $bloodTmp | Out-Null

$env:BLOOD_CACHE_DIR = $bloodCache
if (-not $env:BLOOD_JOBS) { $env:BLOOD_JOBS = '1' }
if (-not $env:BLOOD_THREADS) { $env:BLOOD_THREADS = '2' }
if (-not $env:SOURCE_DATE_EPOCH) { $env:SOURCE_DATE_EPOCH = '1700000000' }

$outExe = $Output
if (-not $outExe) {
    $outDir = Join-Path $bloodDir 'out'
    $outExe = Join-Path $outDir 'thermite.exe'
}
$outExe = [System.IO.Path]::GetFullPath($outExe)
$outParent = Split-Path -Parent $outExe
New-Item -ItemType Directory -Force -Path $outParent | Out-Null

# Verify vendored packages and generated embedded constants.
Invoke-Checked -FilePath 'node' -Arguments @('blood/scripts/vendor.mjs', '--check') -WorkingDirectory $root
Invoke-Checked -FilePath 'node' -Arguments @('blood/scripts/embed.mjs', '--check') -WorkingDirectory $root
Invoke-Checked -FilePath 'node' -Arguments @('blood/scripts/embed_scaffold.mjs', '--check') -WorkingDirectory $root

$prevTemp = $env:TEMP
$prevTmp = $env:TMP
$prevTmpDir = $env:TMPDIR
try {
    $env:TEMP = $bloodTmp
    $env:TMP = $bloodTmp
    $env:TMPDIR = $bloodTmp

    if ($Check) {
        Invoke-Checked -FilePath $bloodExe -Arguments @('--db', $bloodStore, '--no-color', 'check') -WorkingDirectory $bloodDir
    }
    if (-not $SkipBuild) {
        Invoke-Checked -FilePath $bloodExe -Arguments @('--db', $bloodStore, '--no-color', 'build', 'tmcli.main', '-o', $outExe) -WorkingDirectory $bloodDir
        Write-Host "Built $outExe"
    }
    if ($Test) {
        Invoke-Checked -FilePath $bloodExe -Arguments @('--db', $bloodStore, '--no-color', 'test') -WorkingDirectory $bloodDir
    }
    if ($Smoke) {
        if (-not (Test-Path -LiteralPath $outExe)) {
            throw "Expected built binary at $outExe"
        }
        $cliVer = Invoke-CaptureText -FilePath $outExe -Arguments @('--version')
        Write-Host "version: $cliVer"
        [void](Invoke-CaptureText -FilePath $outExe -Arguments @('--help'))

        $refPath = Join-Path (Join-Path $root 'docs') 'reference.md'
        $wantRef = [System.IO.File]::ReadAllBytes($refPath)
        $gotRef = Invoke-CaptureBytes -FilePath $outExe -ArgumentString 'reference'
        if ($gotRef.Length -ne $wantRef.Length) {
            throw "Embedded reference length mismatch: expected $($wantRef.Length), got $($gotRef.Length)"
        }
        for ($i = 0; $i -lt $wantRef.Length; $i++) {
            if ($gotRef[$i] -ne $wantRef[$i]) {
                throw "Embedded reference differs from docs/reference.md at byte $i"
            }
        }

        $smokeDir = Join-Path $bloodTmp ("smoke-" + [guid]::NewGuid().ToString('N'))
        $smokeHome = Join-Path $smokeDir 'home'
        $smokeProj = Join-Path $smokeDir 'proj'
        New-Item -ItemType Directory -Force -Path $smokeHome, $smokeProj | Out-Null
        $prevHome = $env:HOME
        $prevUserProfile = $env:USERPROFILE
        $prevCi = $env:CI
        try {
            $env:HOME = $smokeHome
            $env:USERPROFILE = $smokeHome
            $env:CI = 'true'
            [void](Invoke-CaptureText -FilePath $outExe -Arguments @('init', '--json') -WorkingDirectory $smokeProj)
            $planJson = Invoke-CaptureText -FilePath $outExe -Arguments @('plan', '--stage', 'dev', '--json') -WorkingDirectory $smokeProj
            $plan = $planJson | ConvertFrom-Json
            if (-not $plan.plan) { throw "plan did not return a plan ID" }
            [void](Invoke-CaptureText -FilePath $outExe -Arguments @('apply', '--stage', 'dev', '--plan', [string]$plan.plan, '--json') -WorkingDirectory $smokeProj)
            [void](Invoke-CaptureText -FilePath $outExe -Arguments @('destroy', '--stage', 'dev', '--json') -WorkingDirectory $smokeProj)
            $statusJson = Invoke-CaptureText -FilePath $outExe -Arguments @('status', '--stage', 'dev', '--json') -WorkingDirectory $smokeProj
            $status = $statusJson | ConvertFrom-Json
            if ($status.resources -ne 0) {
                throw "Expected 0 resources after destroy, got $($status.resources)"
            }
            Write-Host "Smoke test passed (init, plan, apply, destroy, status, reference)."
        } finally {
            $env:HOME = $prevHome
            $env:USERPROFILE = $prevUserProfile
            $env:CI = $prevCi
            Remove-Item -LiteralPath $smokeDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
} finally {
    $env:TEMP = $prevTemp
    $env:TMP = $prevTmp
    $env:TMPDIR = $prevTmpDir
}
