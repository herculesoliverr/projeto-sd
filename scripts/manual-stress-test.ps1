param(
  [string]$ApiBaseUrl = "http://localhost:3200",
  [string]$CoreBaseUrl = "http://localhost:8080",
  [int]$TotalRides = 100,
  [int]$ObserveSeconds = 45,
  [switch]$ForceNoDrivers,
  [string]$OutDir = "artifacts"
)

$ErrorActionPreference = "Stop"

function Invoke-Json {
  param(
    [string]$Method,
    [string]$Url,
    [object]$Body = $null
  )

  $headers = @{ "Content-Type" = "application/json" }
  if ($null -eq $Body) {
    return Invoke-RestMethod -Method $Method -Uri $Url -Headers $headers
  }

  $json = $Body | ConvertTo-Json -Depth 10
  return Invoke-RestMethod -Method $Method -Uri $Url -Headers $headers -Body $json
}

function Invoke-Text {
  param([string]$Url)
  try {
    return (Invoke-WebRequest -Method GET -Uri $Url -UseBasicParsing -TimeoutSec 10).Content
  } catch {
    return ""
  }
}

function Read-MetricValue {
  param(
    [string]$MetricsText,
    [string]$MetricName,
    [string]$LabelName = "",
    [string]$LabelValue = ""
  )

  foreach ($line in ($MetricsText -split "`n")) {
    $clean = $line.Trim()
    if (-not $clean.StartsWith($MetricName)) { continue }
    if ($LabelName -and $clean -notmatch "$LabelName=`"$LabelValue`"") { continue }
    $parts = $clean -split "\s+"
    if ($parts.Length -ge 2) {
      return [double]$parts[$parts.Length - 1]
    }
  }
  return $null
}

function Get-Drivers {
  try {
    return @(Invoke-Json -Method GET -Url "$ApiBaseUrl/api/drivers")
  } catch {
    return @()
  }
}

function Get-Stats {
  return Invoke-Json -Method GET -Url "$ApiBaseUrl/api/rides/stats"
}

function Get-Rides {
  return @(Invoke-Json -Method GET -Url "$ApiBaseUrl/api/rides")
}

function Get-Health {
  return Invoke-Json -Method GET -Url "$ApiBaseUrl/health"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$startedAt = Get-Date
$runId = $startedAt.ToString("yyyyMMdd-HHmmss")
$artifactPath = Join-Path $OutDir "manual-stress-$runId.json"

Write-Host "== RideFleet manual stress test =="
Write-Host "API:  $ApiBaseUrl"
Write-Host "Core: $CoreBaseUrl"
Write-Host "Rides concorrentes: $TotalRides"
Write-Host ""

$healthBefore = Get-Health
$driversBefore = Get-Drivers

if ($ForceNoDrivers) {
  foreach ($driver in $driversBefore) {
    if ($driver.availability -eq "AVAILABLE") {
      Invoke-Json -Method PATCH -Url "$ApiBaseUrl/api/drivers/$($driver.id)/availability" -Body @{ availability = "OFFLINE" } | Out-Null
    }
  }
}

$driversAfterSetup = Get-Drivers
$availableDrivers = @($driversAfterSetup | Where-Object { $_.availability -eq "AVAILABLE" }).Count
if ($availableDrivers -gt 0) {
  Write-Host "AVISO: api ainda tem $availableDrivers motorista(s) AVAILABLE."
  Write-Host "Para testar overflow/delegacao, rode com -ForceNoDrivers ou deixe a api-a sem motoristas."
  Write-Host ""
}

$statsBefore = Get-Stats
$metricsBefore = Invoke-Text -Url "$ApiBaseUrl/metrics"
$coreMetricsBefore = Invoke-Text -Url "$CoreBaseUrl/metrics"
$clientDelegatedBefore = Read-MetricValue -MetricsText $metricsBefore -MetricName "ridefleet_rides_total" -LabelName "type" -LabelValue "delegated_out"
$coreAcceptedBefore = Read-MetricValue -MetricsText $coreMetricsBefore -MetricName "ridefleet_rides_local_total"

$passenger = Invoke-Json -Method POST -Url "$ApiBaseUrl/api/passengers" -Body @{
  name = "Stress Pax $runId"
  phone = "34999990000"
}

Write-Host "Passageiro do teste: $($passenger.id)"
Write-Host "Disparando $TotalRides corridas em paralelo..."

$requestStarted = Get-Date
$jobs = for ($i = 1; $i -le $TotalRides; $i++) {
  Start-Job -ScriptBlock {
    param($BaseUrl, $PassengerId, $Index)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
      $payload = @{
        passengerId = $PassengerId
        origin = @{
          label = "Origem stress $Index"
          lat = -19.2045
          lng = -46.2366
        }
        destination = @{
          label = "Destino stress $Index"
          lat = -19.1906
          lng = -46.2454
        }
      } | ConvertTo-Json -Depth 10

      $response = Invoke-WebRequest `
        -Method POST `
        -Uri "$BaseUrl/api/rides" `
        -Headers @{ "Content-Type" = "application/json" } `
        -Body $payload `
        -UseBasicParsing `
        -TimeoutSec 30

      $body = $response.Content | ConvertFrom-Json
      $sw.Stop()
      [pscustomobject]@{
        ok = $true
        httpStatus = [int]$response.StatusCode
        rideId = $body.id
        status = $body.status
        latencyMs = [int]$sw.ElapsedMilliseconds
        error = $null
      }
    } catch {
      $sw.Stop()
      $statusCode = 0
      if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
        $statusCode = [int]$_.Exception.Response.StatusCode
      }
      [pscustomobject]@{
        ok = $false
        httpStatus = $statusCode
        rideId = $null
        status = $null
        latencyMs = [int]$sw.ElapsedMilliseconds
        error = $_.Exception.Message
      }
    }
  } -ArgumentList $ApiBaseUrl, $passenger.id, $i
}

$results = @($jobs | Wait-Job | Receive-Job)
$jobs | Remove-Job -Force
$requestFinished = Get-Date

$okResults = @($results | Where-Object { $_.ok -eq $true })
$failedResults = @($results | Where-Object { $_.ok -ne $true })
$uniqueRideIds = @($okResults | Where-Object { $_.rideId } | Select-Object -ExpandProperty rideId -Unique)
$statuses = $okResults | Group-Object status | Sort-Object Name | ForEach-Object {
  [pscustomobject]@{ status = $_.Name; count = $_.Count }
}

Write-Host "Criadas com sucesso: $($okResults.Count)/$TotalRides"
Write-Host "IDs distintos: $($uniqueRideIds.Count)"
Write-Host "Falhas HTTP/rede: $($failedResults.Count)"
Write-Host ""
Write-Host "Observando drain/fila por $ObserveSeconds segundos..."

Start-Sleep -Seconds $ObserveSeconds

$allRidesAfter = Get-Rides
$runRides = @($allRidesAfter | Where-Object { $_.passengerId -eq $passenger.id })
$statesAfterObservation = $runRides | Group-Object status | Sort-Object Name | ForEach-Object {
  [pscustomobject]@{ status = $_.Name; count = $_.Count }
}

$healthAfter = Get-Health
$statsAfter = Get-Stats
$metricsAfter = Invoke-Text -Url "$ApiBaseUrl/metrics"
$coreMetricsAfter = Invoke-Text -Url "$CoreBaseUrl/metrics"
$clientDelegatedAfter = Read-MetricValue -MetricsText $metricsAfter -MetricName "ridefleet_rides_total" -LabelName "type" -LabelValue "delegated_out"
$coreAcceptedAfter = Read-MetricValue -MetricsText $coreMetricsAfter -MetricName "ridefleet_rides_local_total"

$latencies = @($okResults | Select-Object -ExpandProperty latencyMs | Sort-Object)
$avgLatency = if ($latencies.Count -gt 0) { [math]::Round((($latencies | Measure-Object -Average).Average), 2) } else { 0 }
$maxLatency = if ($latencies.Count -gt 0) { ($latencies | Select-Object -Last 1) } else { 0 }
$p95Index = if ($latencies.Count -gt 0) { [math]::Ceiling($latencies.Count * 0.95) - 1 } else { 0 }
$p95Latency = if ($latencies.Count -gt 0) { $latencies[[math]::Min($p95Index, $latencies.Count - 1)] } else { 0 }
$durationSeconds = [math]::Round(($requestFinished - $requestStarted).TotalSeconds, 2)
$rps = if ($durationSeconds -gt 0) { [math]::Round($TotalRides / $durationSeconds, 2) } else { 0 }

$summary = [pscustomobject]@{
  runId = $runId
  startedAt = $startedAt.ToString("o")
  apiBaseUrl = $ApiBaseUrl
  coreBaseUrl = $CoreBaseUrl
  totalRides = $TotalRides
  observeSeconds = $ObserveSeconds
  forceNoDrivers = [bool]$ForceNoDrivers
  passengerId = $passenger.id
  healthBefore = $healthBefore
  healthAfter = $healthAfter
  driversAvailableAfterSetup = $availableDrivers
  requests = [pscustomobject]@{
    durationSeconds = $durationSeconds
    requestsPerSecond = $rps
    success = $okResults.Count
    failed = $failedResults.Count
    uniqueRideIds = $uniqueRideIds.Count
    averageLatencyMs = $avgLatency
    p95LatencyMs = $p95Latency
    maxLatencyMs = $maxLatency
    initialStatuses = $statuses
  }
  observation = [pscustomobject]@{
    storedRidesForPassenger = $runRides.Count
    statesAfterObservation = $statesAfterObservation
  }
  deltas = [pscustomobject]@{
    statsDelegatedOut = $statsAfter.delegatedOut - $statsBefore.delegatedOut
    statsLocal = $statsAfter.local - $statsBefore.local
    clientMetricDelegatedOut = if ($null -ne $clientDelegatedBefore -and $null -ne $clientDelegatedAfter) { $clientDelegatedAfter - $clientDelegatedBefore } else { $null }
    coreMetricAccepted = if ($null -ne $coreAcceptedBefore -and $null -ne $coreAcceptedAfter) { $coreAcceptedAfter - $coreAcceptedBefore } else { $null }
  }
  failures = $failedResults
}

$summary | ConvertTo-Json -Depth 20 | Set-Content -Path $artifactPath -Encoding UTF8

Write-Host ""
Write-Host "== Resultado resumido =="
Write-Host "Sucesso: $($summary.requests.success)/$TotalRides"
Write-Host "Falhas: $($summary.requests.failed)"
Write-Host "IDs distintos: $($summary.requests.uniqueRideIds)"
Write-Host "Duracao disparo: $durationSeconds s ($rps req/s)"
Write-Host "Latencia media: $avgLatency ms | p95: $p95Latency ms | max: $maxLatency ms"
Write-Host "Delta stats.delegatedOut: $($summary.deltas.statsDelegatedOut)"
Write-Host "Delta stats.local: $($summary.deltas.statsLocal)"
Write-Host "Delta metric delegated_out: $($summary.deltas.clientMetricDelegatedOut)"
Write-Host "Delta metric Core accepted: $($summary.deltas.coreMetricAccepted)"
Write-Host "Health depois: $($healthAfter.status)"
Write-Host "Artefato JSON: $artifactPath"

if ($summary.requests.success -ne $TotalRides -or $summary.requests.uniqueRideIds -ne $TotalRides) {
  Write-Host ""
  Write-Host "ATENCAO: houve perda, erro ou duplicidade no ingresso."
  exit 1
}

Write-Host ""
Write-Host "OK: ingresso sob carga sem perda/duplicidade; API continuou respondendo."
