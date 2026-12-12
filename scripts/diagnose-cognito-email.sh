#!/usr/bin/env bash
# scripts/diagnose-cognito-email.sh
#
# Diagnóstico de solo-lectura para el envío de correos de confirmación
# de Cognito User Pool compartido de goDeluxe.
#
# Verifica:
#   1. Existencia y env vars de la Lambda customEmailSender
#   2. LambdaConfig del User Pool (CustomEmailSender wired?)
#   3. AutoVerifiedAttributes y SignInPolicy.AllowedFirstAuthFactors
#   4. SES account status, identidades verificadas, sandbox
#   5. CloudWatch logs recientes de la Lambda
#
# Uso:
#   ./diagnose-cognito-email.sh
#   USER_POOL_ID=us-east-1_XXXX ./diagnose-cognito-email.sh
#   LAMBDA_NAME=my-function ./diagnose-cognito-email.sh
#
# No modifica nada. Solo lee.

set -euo pipefail

# ─── Configuración ────────────────────────────────────────────────────────
REGION="${REGION:-us-east-1}"
USER_POOL_ID="${USER_POOL_ID:-us-east-1_9C7Bh7NS5}"
LAMBDA_NAME="${LAMBDA_NAME:-amplify-goDeluxe-christia-customEmailSenderlambda8-soKdx7ytqFaW}"
SMS_LAMBDA_NAME="${SMS_LAMBDA_NAME:-cognito-infobip-sms}"
FROM_EMAIL="${FROM_EMAIL:-no-reply@www.godeluxn.com}"
REPLY_TO="${REPLY_TO:-soporte@godeluxe.com}"
LOG_HOURS="${LOG_HOURS:-24}"

PY=$(command -v python3 || command -v python)

# ─── Helpers ─────────────────────────────────────────────────────────────
section() {
  echo
  echo "════════════════════════════════════════════════════════════════"
  echo " $1"
  echo "════════════════════════════════════════════════════════════════"
}

ok()    { printf "  \033[32m✓\033[0m %s\n" "$1"; }
warn()  { printf "  \033[33m!\033[0m %s\n" "$1"; }
err()   { printf "  \033[31m✗\033[0m %s\n" "$1"; }
info()  { printf "  · %s\n" "$1"; }

# ─── 1. Lambda customEmailSender ────────────────────────────────────────
section "1. Lambda customEmailSender ($LAMBDA_NAME)"

if FUNC_JSON=$(aws lambda get-function --function-name "$LAMBDA_NAME" --region "$REGION" 2>/dev/null); then
  CFG=$(echo "$FUNC_JSON" | "$PY" -c "import json,sys; d=json.load(sys.stdin); c=d.get('Configuration',{}); print(c.get('State'), c.get('LastUpdateStatus'), c.get('FunctionArn'), c.get('Timeout'), c.get('LastModified'))")
  STATE=$(echo "$CFG" | awk '{print $1}')
  LUSTAT=$(echo "$CFG" | awk '{print $2}')
  ARN=$(echo "$CFG" | awk '{print $3}')
  TIMEOUT=$(echo "$CFG" | awk '{print $4}')
  MOD=$(echo "$CFG" | awk '{print $5}')

  if [ "$STATE" = "Active" ]; then ok "State: Active"; else err "State: $STATE"; fi
  if [ "$LUSTAT" = "Successful" ]; then ok "LastUpdateStatus: Successful"; else warn "LastUpdateStatus: $LUSTAT"; fi
  info "ARN: $ARN"
  info "Timeout: ${TIMEOUT}s, LastModified: $MOD"

  ENV_FROM=$(echo "$FUNC_JSON" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d.get('Configuration',{}).get('Environment',{}).get('Variables',{}).get('FROM_EMAIL',''))")
  if [ "$ENV_FROM" = "$FROM_EMAIL" ]; then ok "FROM_EMAIL env var: $ENV_FROM"; else err "FROM_EMAIL env var: '${ENV_FROM:-<unset>}' (expected: $FROM_EMAIL)"; fi

  ENV_REPLY=$(echo "$FUNC_JSON" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print(d.get('Configuration',{}).get('Environment',{}).get('Variables',{}).get('REPLY_TO',''))")
  if [ -n "$ENV_REPLY" ]; then ok "REPLY_TO env var: $ENV_REPLY"; else warn "REPLY_TO env var: <unset>"; fi
else
  err "Lambda $LAMBDA_NAME not found in $REGION"
fi

# ─── 2. User Pool LambdaConfig ──────────────────────────────────────────
section "2. Cognito User Pool ($USER_POOL_ID)"

if POOL_JSON=$(aws cognito-idp describe-user-pool --user-pool-id "$USER_POOL_ID" --region "$REGION" 2>/dev/null); then
  info "Name: $(echo "$POOL_JSON" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('UserPool',{}).get('Name',''))")"
  info "LastModified: $(echo "$POOL_JSON" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('UserPool',{}).get('LastModifiedDate',''))")"

  echo
  echo "  LambdaConfig:"
  echo "$POOL_JSON" | "$PY" -c "
import json, sys
d = json.load(sys.stdin)
lc = d.get('UserPool', {}).get('LambdaConfig', {})
if not lc:
    print('    (empty — NO trigger configured)')
else:
    for k, v in lc.items():
        if isinstance(v, dict):
            print(f'    {k}: {v.get(\"LambdaArn\", v)}')
        else:
            print(f'    {k}: {v}')
"

  CUSTOM_EMAIL=$(echo "$POOL_JSON" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('UserPool',{}).get('LambdaConfig',{}).get('CustomEmailSender',{}).get('LambdaArn',''))")
  if [ -n "$CUSTOM_EMAIL" ] && [ "$CUSTOM_EMAIL" = "$ARN" ]; then
    ok "CustomEmailSender apunta a la Lambda correcta"
  elif [ -n "$CUSTOM_EMAIL" ]; then
    err "CustomEmailSender apunta a: $CUSTOM_EMAIL (NO coincide con $LAMBDA_NAME)"
  else
    err "CustomEmailSender NO está configurado en el User Pool"
  fi

  echo
  echo "  AutoVerifiedAttributes:"
  AVA=$(echo "$POOL_JSON" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('UserPool',{}).get('AutoVerifiedAttributes',[]) or [])")
  if [ "$AVA" = "[]" ] || [ -z "$AVA" ]; then
    err "AutoVerifiedAttributes está VACÍO — Cognito no auto-verifica email ni phone"
    err "Esto bloquea el envío de códigos (resend devuelve 'Cannot resend codes')"
  else
    ok "AutoVerifiedAttributes: $AVA"
  fi

  echo
  echo "  SignInPolicy.AllowedFirstAuthFactors:"
  AFA=$(echo "$POOL_JSON" | "$PY" -c "import json,sys; print(','.join(json.load(sys.stdin).get('UserPool',{}).get('Policies',{}).get('SignInPolicy',{}).get('AllowedFirstAuthFactors',[]) or []))")
  if [ -z "$AFA" ]; then
    err "AllowedFirstAuthFactors está VACÍO — ningún first-factor permitido"
  else
    info "$AFA"
    if echo "$AFA" | grep -q "EMAIL_OTP"; then
      ok "EMAIL_OTP está permitido como first-factor"
    else
      err "EMAIL_OTP NO está en AllowedFirstAuthFactors — Cognito no disparará CustomEmailSender"
    fi
  fi
else
  err "No se pudo describir el User Pool $USER_POOL_ID"
fi

# ─── 3. SES ─────────────────────────────────────────────────────────────
section "3. SES (cuenta e identidades)"

SES_ACCT=$(aws sesv2 get-account --region "$REGION" 2>/dev/null || echo '{}')
PROD=$(echo "$SES_ACCT" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('ProductionAccessEnabled', False))" 2>/dev/null || echo "false")
SENT24=$(echo "$SES_ACCT" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('SendQuota',{}).get('SentLast24Hours', 0))" 2>/dev/null || echo "?")
QUOTA=$(echo "$SES_ACCT" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('SendQuota',{}).get('Max24HourSend', 0))" 2>/dev/null || echo "?")

if [ "$PROD" = "True" ]; then
  ok "SES en modo producción (cuota 24h: $QUOTA, enviados 24h: $SENT24)"
else
  warn "SES en modo SANDBOX — solo puede enviar a identidades verificadas"
fi

VER=$(aws ses get-identity-verification-attributes --identities "$FROM_EMAIL" "$REPLY_TO" --region "$REGION" 2>/dev/null || echo '{}')
echo
echo "  Verificación de identidades:"
for ident in "$FROM_EMAIL" "$REPLY_TO"; do
  STATUS=$(echo "$VER" | "$PY" -c "
import json, sys
d = json.load(sys.stdin)
attrs = d.get('VerificationAttributes', {}).get('$ident', {})
print(attrs.get('VerificationStatus', 'NotFound'))
")
  if [ "$STATUS" = "Success" ]; then
    ok "  $ident: verificado (identidad email)"
  else
    info "  $ident: $STATUS (normal si el DOMINIO padre está verificado)"
  fi
done

DOMAIN=$(echo "$FROM_EMAIL" | awk -F@ '{print $2}')
if [ -n "$DOMAIN" ]; then
  DOM_VER=$(aws ses get-identity-verification-attributes --identities "$DOMAIN" --region "$REGION" 2>/dev/null || echo '{}')
  DOM_STATUS=$(echo "$DOM_VER" | "$PY" -c "
import json, sys
d = json.load(sys.stdin)
attrs = d.get('VerificationAttributes', {}).get('$DOMAIN', {})
print(attrs.get('VerificationStatus', 'NotFound'))
")
  if [ "$DOM_STATUS" = "Success" ]; then
    ok "  Dominio $DOMAIN: verificado"
  else
    warn "  Dominio $DOMAIN: $DOM_STATUS"
  fi
fi

# ─── 4. CloudWatch logs recientes ───────────────────────────────────────
section "4. CloudWatch logs (últimas $LOG_HOURS horas)"

START_TS=$("$PY" -c "import time; print(int((time.time() - ${LOG_HOURS}*3600)*1000))")

LOGS_JSON=$(aws logs filter-log-events \
  --log-group-name "/aws/lambda/$LAMBDA_NAME" \
  --start-time "$START_TS" \
  --region "$REGION" \
  --max-items 50 2>/dev/null || echo '{"events":[]}')

echo "$LOGS_JSON" | "$PY" -c "
import json, sys
from datetime import datetime, timezone
d = json.load(sys.stdin)
events = d.get('events', [])
print(f'  Total events: {len(events)}')
if not events:
    print('  ⚠ No hay eventos. El trigger NO se está invocando.')
else:
    last = events[-1]
    ts = last.get('timestamp', 0)
    print(f'  Most recent: {datetime.fromtimestamp(ts/1000, tz=timezone.utc).isoformat()}Z')
    success = sum(1 for e in events if 'Verification email sent' in (e.get('message') or ''))
    errors = sum(1 for e in events if 'ERROR' in (e.get('message') or ''))
    print(f'  Successful sends: {success}')
    print(f'  Errors: {errors}')
    if errors:
        print()
        print('  Last 3 errors:')
        errs = [e for e in events if 'ERROR' in (e.get('message') or '')]
        for e in errs[-3:]:
            ts = e.get('timestamp', 0)
            msg = (e.get('message') or '').strip()[:200]
            print(f'    [{datetime.fromtimestamp(ts/1000, tz=timezone.utc).isoformat()}] {msg}')
"

# ─── Resumen ejecutivo ─────────────────────────────────────────────────
section "RESUMEN"

HAS_LAMBDA_TRIGGER=$([ -n "$CUSTOM_EMAIL" ] && echo "yes" || echo "no")
HAS_EMAIL_OTP=$(echo "$AFA" | grep -q "EMAIL_OTP" && echo "yes" || echo "no")
HAS_AUTO_VERIFIED=$([ "$AVA" != "[]" ] && [ -n "$AVA" ] && echo "yes" || echo "no")
LAMBDA_OK=$([ "$STATE" = "Active" ] && [ "$LUSTAT" = "Successful" ] && [ "$ENV_FROM" = "$FROM_EMAIL" ] && echo "yes" || echo "no")

echo "  Lambda customEmailSender:           $([ "$LAMBDA_OK" = "yes" ] && ok "OK" || err "PROBLEMAS")"
echo "  Lambda wired al User Pool:          $([ "$HAS_LAMBDA_TRIGGER" = "yes" ] && ok "OK" || err "FALTA")"
echo "  AutoVerifiedAttributes con email:   $([ "$HAS_AUTO_VERIFIED" = "yes" ] && ok "OK" || err "FALTA")"
echo "  EMAIL_OTP en AllowedFirstAuthFactors: $([ "$HAS_EMAIL_OTP" = "yes" ] && ok "OK" || err "FALTA")"
echo "  SES en producción:                  $([ "$PROD" = "True" ] && ok "OK" || err "EN SANDBOX")"
echo

if [ "$LAMBDA_OK" = "yes" ] && [ "$HAS_LAMBDA_TRIGGER" = "yes" ] && [ "$HAS_AUTO_VERIFIED" = "yes" ] && [ "$HAS_EMAIL_OTP" = "yes" ]; then
  ok "TODO EN ORDEN — Los correos de confirmación deberían estar llegando."
else
  err "HAY CONFIGURACIONES FALTANTES — Ejecuta fix-cognito-email-trigger.sh para remediarlas."
fi
echo
