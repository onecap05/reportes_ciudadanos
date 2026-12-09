#Requires -Version 5.1
[CmdletBinding()]
param(
    [ValidatePattern('^[A-Z0-9][A-Z0-9-]{2,23}$')][string] $Batch = 'CIVICO-01'
)

$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'seed-civic-demo.ps1') -Batch $Batch -Actors citizen,xalapaManager,xalapaWorker -Apply
