param([Parameter(Mandatory=$true)][string]$Destination)
$ErrorActionPreference='Stop'
$root=Join-Path $Destination 'Tradora-Paper'
$lib='artifacts/trading-terminal/src/lib'
if(Test-Path $root){throw 'Choose a clean output directory'}
New-Item -ItemType Directory -Force (Join-Path $root $lib),(Join-Path $root 'paper-lab') | Out-Null
foreach($file in 'ea.mjs','portfolio.mjs','sessions.mjs'){
Copy-Item "$lib/$file" (Join-Path $root $lib)
}
foreach($file in 'server.mjs','engine.mjs','test.mjs','README.md','Tradora.html'){
Copy-Item "paper-lab/$file" (Join-Path $root 'paper-lab')
}
Copy-Item 'paper-lab/README.md' (Join-Path $root 'README.md')
@('@echo off','cd /d "%~dp0"','echo Open http://127.0.0.1:8787 in your browser once the service starts.','echo Keep this window open until all paper positions are closed.','node paper-lab\server.mjs','pause') | Set-Content (Join-Path $root 'Start-Tradora.cmd') -Encoding ascii
$zip=Join-Path $Destination 'Tradora-Paper.zip'
Compress-Archive -Path "$root/*" -DestinationPath $zip -Force
$payload=[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path $zip)))
$card='<section><h2>Start the local paper service</h2><p>This file includes the complete app. Download and extract the ZIP, then run Start-Tradora.cmd or use <code>node paper-lab/server.mjs</code> with Node 22.18 or newer. Open <a href="http://127.0.0.1:8787">the local interface</a> to enter paper credentials. This preview cannot submit orders.</p><a download="Tradora-Paper.zip" href="data:application/zip;base64,'+$payload+'">Download included app and server</a></section>'
(Get-Content 'paper-lab/Tradora.html' -Raw).Replace('<!--PACK-->',$card)|Set-Content (Join-Path $Destination 'Tradora-Paper.html') -Encoding utf8NoBOM
