[CmdletBinding()]
param(
    # By default, replace listeners from an earlier run.  This keeps the
    # browser, API code, and Vite environment configuration in sync.
    [switch]$KeepRunningServices,

    [ValidateRange(1, 65535)]
    [int]$ApiPort = 8000,

    [ValidateRange(1, 65535)]
    [int]$FrontendPort = 5173
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSCommandPath
$pythonExecutable = Join-Path $projectRoot 'venv\Scripts\python.exe'
$frontendDirectory = Join-Path $projectRoot 'frontend'
$logDirectory = Join-Path $projectRoot 'logs'

function Get-ListeningProcessId {
    param([int]$Port)

    $processIds = @()
    $processIds += @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess)

    # Get-NetTCPConnection can omit a listener in restricted/non-elevated
    # shells. netstat provides a second source so we don't start a second API
    # on a port that is already occupied.
    $netstat = Join-Path $env:SystemRoot 'System32\netstat.exe'
    if (Test-Path $netstat) {
        foreach ($line in (& $netstat -ano -p tcp 2>$null)) {
            if ($line -match '^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$' -and [int]$Matches[1] -eq $Port) {
                $processIds += [int]$Matches[2]
            }
        }
    }

    return @($processIds | Where-Object { $_ } | Sort-Object -Unique)
}

function Stop-LocalListener {
    param(
        [int]$Port,
        [string]$Name
    )

    $listenerProcessIds = @(Get-ListeningProcessId -Port $Port)
    if ($listenerProcessIds.Count -eq 0) {
        return
    }

    $servicePattern = switch ($Name) {
        'API' { '(?i)(uvicorn.*app\.main:app|app\.main:app.*uvicorn)' }
        'frontend' { '(?i)(vite|npm(?:\.cmd)?\s+run\s+dev)' }
        default { $null }
    }

    # Process command-line inspection may be restricted in some Windows
    # sessions. If so, fall back to stopping only an expected process type for
    # this specific service (Python for the API, Node for Vite).
    $processes = @()
    try {
        $processes = @(Get-CimInstance Win32_Process -ErrorAction Stop)
    } catch {
        $processes = @()
    }

    foreach ($listenerProcessId in $listenerProcessIds) {
        $listenerProcessId = [int]$listenerProcessId
        $current = $processes | Where-Object ProcessId -eq $listenerProcessId | Select-Object -First 1
        $serviceRoot = $null
        for ($depth = 0; $current -and $depth -lt 12; $depth++) {
            if ($servicePattern -and $current.CommandLine -match $servicePattern) {
                $serviceRoot = $current
                break
            }
            $parentId = [int]$current.ParentProcessId
            if ($parentId -le 0) {
                break
            }
            $current = $processes | Where-Object ProcessId -eq $parentId | Select-Object -First 1
        }

        if ($serviceRoot) {
            $taskkill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
            $null = & $taskkill /PID $serviceRoot.ProcessId /T /F 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw "Could not stop the $Name process tree on port $Port (PID $($serviceRoot.ProcessId))."
            }
            Write-Host "Stopped the $Name process tree on port $Port."
        } else {
            $owner = Get-Process -Id $listenerProcessId -ErrorAction SilentlyContinue
            if (-not $owner) {
                continue
            }
            $expectedOwner = switch ($Name) {
                'API' { $owner.ProcessName -match '^(?i:pythonw?|uvicorn)$' }
                'frontend' { $owner.ProcessName -match '^(?i:node|npm)$' }
                default { $false }
            }
            if (-not $expectedOwner) {
                throw "Port $Port is owned by PID $listenerProcessId ($($owner.ProcessName)), not the expected $Name process. Close that service yourself; the launcher will not terminate an unrelated process."
            }

            $taskkill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
            $null = & $taskkill /PID $listenerProcessId /T /F 2>&1
            if ($LASTEXITCODE -ne 0) {
                throw "Could not stop $Name listener PID $listenerProcessId on port $Port. Stop it from its original terminal with Ctrl+C, then run this script again."
            }
            Write-Host "Stopped $Name process tree (PID $listenerProcessId) on port $Port."
        }
    }

    for ($attempt = 0; $attempt -lt 15 -and (Get-ListeningProcessId -Port $Port); $attempt++) {
        Start-Sleep -Seconds 1
    }
    if (@(Get-ListeningProcessId -Port $Port).Count -gt 0) {
        $remainingPids = @(Get-ListeningProcessId -Port $Port) -join ', '
        throw "Port $Port is still occupied after stopping $Name (listener PID(s): $remainingPids). Stop the original process from its terminal with Ctrl+C before restarting."
    }
}

function Test-RequiredApiRoutes {
    param([int]$Port)

    try {
        $openApi = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/openapi.json" -TimeoutSec 2
        $studentRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/students/{student_id}'
        $teacherRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/teachers/{teacher_id}'
        $timetableRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/academics/timetable'
        $timetableEntryRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/academics/timetable/{entry_id}'
        $attendanceSectionsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/attendance/sections'
        $attendanceSectionRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/attendance/sections/{section_id}'
        $teacherAttendanceRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/attendance/teachers'
        $myAttendanceRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/attendance/me'
        $classTeacherRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/academics/sections/{section_id}/class-teacher'
        $leaveRequestsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/leave-requests'
        $leaveRequestReviewRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/leave-requests/{request_id}'
        $reportRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/reports/generate'
        $dashboardSummaryRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/dashboard/summary'
        $feeClassesRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/fees/classes'
        $feeItemsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/fees/items'
        $classFeeInvoiceRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/fees/invoices/class'
        $classSectionsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/academics/class-sections'
        $employeeSalaryListRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/salaries/employees'
        $employeeSalaryUpdateRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/salaries/employees/{teacher_id}/salary'
        $employeeSalaryPaymentRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/salaries/payments'
        $notificationsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/notifications'
        $parentConcernsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/parent-concerns'
        $parentConcernReviewRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/parent-concerns/{concern_id}'
        $stationeryRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/stationery'
        $messagesOptionsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/messages/options'
        $messagesPreviewRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/messages/preview'
        $messagesRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/messages'
        $homeworkOptionsRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/homework/options'
        $homeworkRoute = $openApi.paths.PSObject.Properties | Where-Object Name -eq '/homework'
        $dashboardSummarySchema = $openApi.components.schemas.PSObject.Properties | Where-Object Name -eq 'DashboardSummary'
        $dashboardHasTeacherAttendance = $false
        if ($dashboardSummarySchema) {
            $dashboardHasTeacherAttendance = $dashboardSummarySchema.Value.properties.PSObject.Properties.Name -contains 'teacher_attendance'
        }
        if (-not $studentRoute -or -not $teacherRoute -or -not $timetableRoute -or -not $timetableEntryRoute -or
            -not $attendanceSectionsRoute -or -not $attendanceSectionRoute -or -not $teacherAttendanceRoute -or
            -not $myAttendanceRoute -or -not $classTeacherRoute -or -not $leaveRequestsRoute -or
            -not $leaveRequestReviewRoute -or -not $reportRoute -or -not $dashboardSummaryRoute -or
            -not $feeClassesRoute -or -not $feeItemsRoute -or -not $classFeeInvoiceRoute -or
            -not $classSectionsRoute -or
            -not $employeeSalaryListRoute -or -not $employeeSalaryUpdateRoute -or -not $employeeSalaryPaymentRoute -or
            -not $notificationsRoute -or -not $parentConcernsRoute -or -not $parentConcernReviewRoute -or
            -not $stationeryRoute -or -not $messagesOptionsRoute -or -not $messagesPreviewRoute -or -not $messagesRoute -or
            -not $homeworkOptionsRoute -or -not $homeworkRoute -or
            -not $dashboardHasTeacherAttendance) {
            return $false
        }
        $studentMethods = @($studentRoute.Value.PSObject.Properties.Name)
        $teacherMethods = @($teacherRoute.Value.PSObject.Properties.Name)
        $timetableMethods = @($timetableRoute.Value.PSObject.Properties.Name)
        $timetableEntryMethods = @($timetableEntryRoute.Value.PSObject.Properties.Name)
        $attendanceSectionsMethods = @($attendanceSectionsRoute.Value.PSObject.Properties.Name)
        $attendanceSectionMethods = @($attendanceSectionRoute.Value.PSObject.Properties.Name)
        $teacherAttendanceMethods = @($teacherAttendanceRoute.Value.PSObject.Properties.Name)
        $myAttendanceMethods = @($myAttendanceRoute.Value.PSObject.Properties.Name)
        $classTeacherMethods = @($classTeacherRoute.Value.PSObject.Properties.Name)
        $leaveRequestMethods = @($leaveRequestsRoute.Value.PSObject.Properties.Name)
        $leaveRequestReviewMethods = @($leaveRequestReviewRoute.Value.PSObject.Properties.Name)
        $reportMethods = @($reportRoute.Value.PSObject.Properties.Name)
        $feeClassesMethods = @($feeClassesRoute.Value.PSObject.Properties.Name)
        $feeItemsMethods = @($feeItemsRoute.Value.PSObject.Properties.Name)
        $classFeeInvoiceMethods = @($classFeeInvoiceRoute.Value.PSObject.Properties.Name)
        $classSectionsMethods = @($classSectionsRoute.Value.PSObject.Properties.Name)
        $employeeSalaryListMethods = @($employeeSalaryListRoute.Value.PSObject.Properties.Name)
        $employeeSalaryUpdateMethods = @($employeeSalaryUpdateRoute.Value.PSObject.Properties.Name)
        $employeeSalaryPaymentMethods = @($employeeSalaryPaymentRoute.Value.PSObject.Properties.Name)
        $notificationsMethods = @($notificationsRoute.Value.PSObject.Properties.Name)
        $parentConcernsMethods = @($parentConcernsRoute.Value.PSObject.Properties.Name)
        $parentConcernReviewMethods = @($parentConcernReviewRoute.Value.PSObject.Properties.Name)
        $stationeryMethods = @($stationeryRoute.Value.PSObject.Properties.Name)
        $messagesOptionsMethods = @($messagesOptionsRoute.Value.PSObject.Properties.Name)
        $messagesPreviewMethods = @($messagesPreviewRoute.Value.PSObject.Properties.Name)
        $messagesMethods = @($messagesRoute.Value.PSObject.Properties.Name)
        $homeworkOptionsMethods = @($homeworkOptionsRoute.Value.PSObject.Properties.Name)
        $homeworkMethods = @($homeworkRoute.Value.PSObject.Properties.Name)
        return (($studentMethods -contains 'put') -and
            ($teacherMethods -contains 'put') -and
            ($timetableMethods -contains 'post') -and
            ($timetableEntryMethods -contains 'put') -and
            ($timetableEntryMethods -contains 'delete') -and
            ($attendanceSectionsMethods -contains 'get') -and
            ($attendanceSectionMethods -contains 'get') -and
            ($attendanceSectionMethods -contains 'post') -and
            ($teacherAttendanceMethods -contains 'get') -and
            ($teacherAttendanceMethods -contains 'post') -and
            ($myAttendanceMethods -contains 'get') -and
            ($classTeacherMethods -contains 'put') -and
            ($leaveRequestMethods -contains 'get') -and
            ($leaveRequestMethods -contains 'post') -and
            ($leaveRequestReviewMethods -contains 'patch') -and
            ($reportMethods -contains 'get') -and
            ($feeClassesMethods -contains 'get') -and
            ($feeItemsMethods -contains 'get') -and
            ($classFeeInvoiceMethods -contains 'post') -and
            ($classSectionsMethods -contains 'get') -and
            ($employeeSalaryListMethods -contains 'get') -and
            ($employeeSalaryUpdateMethods -contains 'put') -and
            ($employeeSalaryPaymentMethods -contains 'post') -and
            ($notificationsMethods -contains 'get') -and
            ($parentConcernsMethods -contains 'get') -and
            ($parentConcernsMethods -contains 'post') -and
            ($parentConcernReviewMethods -contains 'patch') -and
            ($stationeryMethods -contains 'get') -and
            ($stationeryMethods -contains 'post') -and
            ($messagesOptionsMethods -contains 'get') -and
            ($messagesPreviewMethods -contains 'get') -and
            ($messagesMethods -contains 'get') -and
            ($messagesMethods -contains 'post') -and
            ($homeworkOptionsMethods -contains 'get') -and
            ($homeworkMethods -contains 'get') -and
            ($homeworkMethods -contains 'post'))
    } catch {
        return $false
    }
}

function Test-FrontendRoute {
    param([int]$Port)

    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/login" -TimeoutSec 2
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

if (-not (Test-Path $pythonExecutable)) {
    throw "Python virtual environment not found: $pythonExecutable"
}

if (-not (Test-Path $frontendDirectory)) {
    throw "Frontend directory not found: $frontendDirectory"
}

New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null

if (-not $KeepRunningServices) {
    Stop-LocalListener -Port $ApiPort -Name 'API'
    Stop-LocalListener -Port $FrontendPort -Name 'frontend'
}

# Refuse to launch Uvicorn if another process acquired the port during the
# cleanup/startup window. This turns a confusing WinError 10048 into a direct
# owner diagnostic instead of starting a second API that immediately exits.
$occupiedApiPids = @(Get-ListeningProcessId -Port $ApiPort)
if ($occupiedApiPids.Count -gt 0 -and -not $KeepRunningServices) {
    $owners = foreach ($pidValue in $occupiedApiPids) {
        $process = Get-Process -Id $pidValue -ErrorAction SilentlyContinue
        if ($process) { "PID ${pidValue} ($($process.ProcessName))" } else { "PID ${pidValue}" }
    }
    throw "Port $ApiPort is still occupied: $($owners -join ', '). Stop the API from the terminal that started it (Ctrl+C), then rerun .\start-local.ps1. No new API was started."
}

# A machine-level DATABASE_URL can override .env in Pydantic Settings. Remove
# it only from this launcher process so app.core.config always reads this
# project's .env file.
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue

if (-not (Get-ListeningProcessId -Port $ApiPort)) {
    Start-Process -FilePath $pythonExecutable `
        -ArgumentList @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', $ApiPort) `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logDirectory 'api.log') `
        -RedirectStandardError (Join-Path $logDirectory 'api-error.log')
    Write-Host "Started API on http://127.0.0.1:$ApiPort"
} else {
    Write-Host "API is already running on port $ApiPort."
}

# Do not report a successful local start if the listener is an older API build
# that cannot handle directory edits, timetable, leave requests, role-based attendance,
# teacher-attendance dashboard summary, class-wide fee invoices, notifications, parent concerns, or homework.
$apiHasRequiredRoutes = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if (Test-RequiredApiRoutes -Port $ApiPort) {
        $apiHasRequiredRoutes = $true
        break
    }
    Start-Sleep -Seconds 1
}
if (-not $apiHasRequiredRoutes) {
    $apiErrorLog = Join-Path $logDirectory 'api-error.log'
    $diagnostic = if (Test-Path $apiErrorLog) { (Get-Content $apiErrorLog -Tail 12) -join [Environment]::NewLine } else { 'No API error log was created.' }
    $remainingApiPids = @(Get-ListeningProcessId -Port $ApiPort)
    $listenerNote = if ($remainingApiPids.Count) { "Port $ApiPort is currently owned by PID(s): $($remainingApiPids -join ', ')." } else { "No process is currently listening on port $ApiPort." }
    $keepRunningNote = if ($KeepRunningServices) { 'This run used -KeepRunningServices; rerun without that switch to replace a stale API.' } else { '' }
    throw "The API on port $ApiPort did not load the required student, teacher, timetable, class-teacher, leave-request, attendance, report, dashboard, class-wide fee invoice, notification, parent concern, stationery, messaging, and homework routes. $listenerNote $keepRunningNote Inspect logs/api-error.log. $diagnostic"
}
Write-Host "Verified student/teacher directory, academic class-section, timetable and class-teacher, leave-request, attendance, report, fee, salary, notification, parent concern, stationery, messaging, and homework API routes."

if (-not (Get-ListeningProcessId -Port $FrontendPort)) {
    # Browser requests use Vite's same-origin /api proxy. Keeping the API
    # target server-side also makes Dev Tunnel links work from other devices.
    $env:VITE_API_URL = '/api'
    $env:VITE_API_PROXY_TARGET = "http://127.0.0.1:$ApiPort"
    $npmExecutable = (Get-Command npm.cmd -ErrorAction Stop).Source
    # Dev Tunnels must be able to reach the frontend listener. Binding to
    # every local interface prevents the public tunnel from returning 502.
    Start-Process -FilePath $npmExecutable `
        -ArgumentList @('run', 'dev', '--', '--host', '0.0.0.0', '--port', $FrontendPort, '--strictPort') `
        -WorkingDirectory $frontendDirectory `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logDirectory 'frontend.log') `
        -RedirectStandardError (Join-Path $logDirectory 'frontend-error.log')
    Write-Host "Started frontend on http://127.0.0.1:$FrontendPort"
} else {
    Write-Host "Frontend is already running on port $FrontendPort."
}

$frontendIsReady = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    if (Test-FrontendRoute -Port $FrontendPort) {
        $frontendIsReady = $true
        break
    }
    Start-Sleep -Seconds 1
}
if (-not $frontendIsReady) {
    $frontendErrorLog = Join-Path $logDirectory 'frontend-error.log'
    $diagnostic = if (Test-Path $frontendErrorLog) { (Get-Content $frontendErrorLog -Tail 12) -join [Environment]::NewLine } else { 'No frontend error log was created.' }
    throw "The frontend on port $FrontendPort did not respond at http://127.0.0.1:$FrontendPort/login. Inspect logs/frontend-error.log. $diagnostic"
}

Write-Host "Verified frontend on http://127.0.0.1:$FrontendPort/login"
