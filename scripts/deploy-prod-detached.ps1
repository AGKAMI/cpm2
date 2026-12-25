$envFile = "C:\Users\ojuni\Documents\GAMES\cpm2\.env.local"
$workdir = "C:\Users\ojuni\Documents\GAMES\cpm2"
$out = "C:\Users\ojuni\Documents\GAMES\cpm2\logs\deploy-1216-fix.log"
$err = "C:\Users\ojuni\Documents\GAMES\cpm2\logs\deploy-1216-fix.err.log"

# NOTE (2026-12-17): do NOT source cpm2\.env.local into this process.
# It carries VERCEL_OIDC_TOKEN / VERCEL_URL from a build, and the CLI prefers
# that expired OIDC token over the valid global auth -> 401 UNAUTHORIZED.
# `vercel whoami` with the clean global auth returns agkami, so the global
# token is fine; the deploy only needs it.

$p = Start-Process -FilePath "npx" -ArgumentList "vercel","--prod","--yes" `
    -WorkingDirectory $workdir -RedirectStandardOutput $out -RedirectStandardError $err -WindowStyle Hidden -PassThru
Write-Output ("launched pid {0}" -f $p.Id)