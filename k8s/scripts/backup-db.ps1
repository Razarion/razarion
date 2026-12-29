# MariaDB Backup Script fuer Razarion K8s
# Erstellt den Dump IM Pod, packt ihn dort und holt ihn in geprueften Teilstuecken
#
# Warum nicht direkt durch den Tunnel dumpen: port-forward und exec brechen lange
# Datenstroeme mittendrin ab (mariadb-dump Error 2013). Ein Dump kann nach einem
# Abbruch nicht fortgesetzt werden, ein Teilstueck einer Datei schon.
#
# Sicherheit:
#  - Uebertragung laeuft TLS-verschluesselt via kube-apiserver, kein offener Port.
#  - Root-PW wird nur im Pod aus dessen Umgebung gelesen (MYSQL_PWD), es verlaesst
#    den Pod nicht und steht nicht in der Prozessliste.
#  - Die temporaeren Dateien im Pod und lokal werden im finally-Block geloescht.

$ErrorActionPreference = "Stop"

$BackupDir      = "C:\dev\backup\razarion_db"
$DateString     = Get-Date -Format "yyyy_MM_dd"
$BackupName     = "db_$DateString"
$TempSqlFile    = "$BackupDir\$BackupName.sql"
$ZipFile        = "$BackupDir\$BackupName.zip"
$Pod            = "razarion-mariadb-0"
$RunId          = "razarion_backup_$(Get-Date -Format 'yyyyMMdd_HHmmss')_$PID"
$PodDir         = "/tmp/$RunId"
$LocalDir       = Join-Path $env:TEMP $RunId
$MaxAttempts    = 30   # pro Teilstueck; im Test brach mehr als jede zweite Uebertragung ab
$StallSeconds   = 6    # Sekunden ohne neue Daten, dann neuer Versuch
$Parallel       = 6

if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir | Out-Null
}

if (Test-Path $ZipFile) {
    $Counter = 2
    do {
        $ZipFile = "$BackupDir\${BackupName}_$Counter.zip"
        $Counter++
    } while (Test-Path $ZipFile)
    Write-Host "Backup fuer heute existiert bereits, verwende: $ZipFile"
}

function Get-Sha256([string]$Path) {
    return (Get-FileHash -Path $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

# Get-Item meldet bei einer noch offenen Datei eine veraltete Groesse, ein eigenes Handle nicht
function Get-OpenFileLength([string]$Path) {
    $fs = [System.IO.File]::Open($Path, 'Open', 'Read', 'ReadWrite')
    try { return $fs.Length } finally { $fs.Dispose() }
}

function Stop-Download($Process) {
    if (-not $Process.HasExited) {
        try { $Process.Kill() } catch { }
    }
    $Process.WaitForExit()
}

New-Item -ItemType Directory -Path $LocalDir | Out-Null

try {
    # 1. Dump im Pod erstellen, packen und in Teilstuecke zerlegen.
    #    nice: der Dump soll das laufende Spiel nicht bremsen. pipefail: sonst
    #    verdeckt der Erfolg von gzip einen Fehler von mysqldump.
    #    Keine Anfuehrungszeichen im Befehl, PowerShell 5.1 reicht sie nicht korrekt weiter.
    Write-Host "Erstelle Dump im Pod $Pod..." -ForegroundColor Cyan
    $podScript = @(
        'set -e -o pipefail',
        'umask 077',
        "mkdir $PodDir",
        "cd $PodDir",
        'export MYSQL_PWD=$MARIADB_ROOT_PASSWORD',
        'nice -n 19 mysqldump --hex-blob --single-transaction --quick --max-allowed-packet=1G -u root razarion | nice -n 19 gzip > dump.sql.gz',
        'sha256sum dump.sql.gz',
        'split -b 1M -d -a 4 dump.sql.gz part.',
        'sha256sum part.*'
    ) -join '; '
    $sums = @(kubectl exec $Pod -c mariadb -- bash -c $podScript)
    if ($LASTEXITCODE -ne 0) { throw "Dump im Pod fehlgeschlagen (ExitCode $LASTEXITCODE)" }

    $entries = @($sums | ForEach-Object {
        if ($_ -match '^([0-9a-f]{64})\s+(\S+)$') {
            [pscustomobject]@{ Hash = $Matches[1]; Name = $Matches[2] }
        }
    })
    $whole = $entries | Where-Object { $_.Name -eq 'dump.sql.gz' }
    $parts = @($entries | Where-Object { $_.Name -like 'part.*' } | Sort-Object Name)
    if (-not $whole -or $parts.Count -eq 0) { throw "Pruefsummen aus dem Pod fehlen" }

    # 2. Teilstuecke parallel holen. Jedes wird fuer sich ueberwacht: ein abgebrochener
    #    oder stillstehender Strom wird sofort neu gestartet, ohne auf die anderen zu warten.
    #    Start-Process schreibt stdout bytegenau in die Datei, eine PowerShell-Pipe
    #    wuerde die Binaerdaten zerstoeren.
    Write-Host "Hole $($parts.Count) Teilstuecke..." -ForegroundColor Cyan
    $queue = New-Object System.Collections.Queue
    foreach ($part in $parts) { $queue.Enqueue([pscustomobject]@{ Part = $part; Attempt = 1 }) }
    $active = @()
    $retries = 0
    try {
        while ($queue.Count -gt 0 -or $active.Count -gt 0) {
            while ($queue.Count -gt 0 -and $active.Count -lt $Parallel) {
                $job = $queue.Dequeue()
                # Eigene Datei je Versuch: die alte kann noch kurz gesperrt sein
                $file = Join-Path $LocalDir "$($job.Part.Name).$($job.Attempt)"
                $proc = Start-Process kubectl -NoNewWindow -PassThru `
                    -ArgumentList "exec $Pod -c mariadb -- cat $PodDir/$($job.Part.Name)" `
                    -RedirectStandardOutput $file -RedirectStandardError "$file.err"
                $active += [pscustomobject]@{
                    Job = $job; Process = $proc; File = $file; Size = 0; LastProgress = Get-Date
                }
            }
            Start-Sleep -Milliseconds 200

            $still = @()
            foreach ($a in $active) {
                if (-not $a.Process.HasExited) {
                    $size = Get-OpenFileLength $a.File
                    if ($size -ne $a.Size) { $a.Size = $size; $a.LastProgress = Get-Date }
                    if (((Get-Date) - $a.LastProgress).TotalSeconds -lt $StallSeconds) {
                        $still += $a
                        continue
                    }
                }
                Stop-Download $a.Process
                if ((Get-Sha256 $a.File) -eq $a.Job.Part.Hash) {
                    Move-Item $a.File (Join-Path $LocalDir $a.Job.Part.Name)
                } elseif ($a.Job.Attempt -ge $MaxAttempts) {
                    $err = Get-Content "$($a.File).err" -Raw
                    throw "$($a.Job.Part.Name) nach $MaxAttempts Versuchen unvollstaendig: $err"
                } else {
                    $retries++
                    $a.Job.Attempt++
                    $queue.Enqueue($a.Job)
                }
            }
            $active = $still
        }
    }
    finally {
        foreach ($a in $active) { Stop-Download $a.Process }
    }
    if ($retries -gt 0) { Write-Host "  $retries abgebrochene Uebertragungen wiederholt" -ForegroundColor Yellow }

    # 3. Zusammensetzen, pruefen, entpacken
    $gzFile = Join-Path $LocalDir "dump.sql.gz"
    $out = [System.IO.File]::Create($gzFile)
    try {
        foreach ($part in $parts) {
            $in = [System.IO.File]::OpenRead((Join-Path $LocalDir $part.Name))
            try { $in.CopyTo($out) } finally { $in.Dispose() }
        }
    }
    finally { $out.Dispose() }
    if ((Get-Sha256 $gzFile) -ne $whole.Hash) { throw "Pruefsumme des Dumps stimmt nicht" }

    $in = [System.IO.File]::OpenRead($gzFile)
    $gz = New-Object System.IO.Compression.GZipStream($in, [System.IO.Compression.CompressionMode]::Decompress)
    $out = [System.IO.File]::Create($TempSqlFile)
    try { $gz.CopyTo($out) } finally { $out.Dispose(); $gz.Dispose(); $in.Dispose() }

    # mysqldump schreibt diese Zeile nur, wenn es bis zum Ende gekommen ist
    $lastLine = Get-Content $TempSqlFile -Tail 1
    if ($lastLine -notlike '-- Dump completed*') { throw "Dump ist unvollstaendig, letzte Zeile fehlt" }
    Write-Host "Download OK: $([math]::Round((Get-Item $TempSqlFile).Length/1MB, 2)) MB" -ForegroundColor Green

    # 4. ZIP erstellen
    Write-Host "Erstelle ZIP-Archiv..." -ForegroundColor Cyan
    Compress-Archive -Path $TempSqlFile -DestinationPath $ZipFile -Force
}
finally {
    Remove-Item $TempSqlFile -Force -ErrorAction SilentlyContinue
    Remove-Item $LocalDir -Recurse -Force -ErrorAction SilentlyContinue
    kubectl exec $Pod -c mariadb -- rm -rf $PodDir
    if ($LASTEXITCODE -ne 0) { Write-Warning "Konnte $PodDir im Pod nicht loeschen" }
}

$FileSize = (Get-Item $ZipFile).Length / 1MB
Write-Host ""
Write-Host "Backup erfolgreich erstellt: $ZipFile" -ForegroundColor Green
Write-Host "Groesse: $([math]::Round($FileSize, 2)) MB"
