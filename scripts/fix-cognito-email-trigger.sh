#!/usr/bin/env bash
# scripts/fix-cognito-email-trigger.sh
#
# Remedia el envío de correos de confirmación de Cognito agregando:
#   1. EMAIL_OTP a SignInPolicy.AllowedFirstAuthFactors
#   2. "email" a AutoVerifiedAttributes
#   3. Restaura el LambdaConfig si fue borrado accidentalmente
#
# Por defecto corre en MODO DRY-RUN: solo muestra qué va a cambiar.
# Para aplicar los cambios, usa --apply.
#
# Uso:
#   ./fix-cognito-email-trigger.sh              # dry-run (default)
#   ./fix-cognito-email-trigger.sh --apply      # aplica los cambios
#   USER_POOL_ID=us-east-1_XXXX ./fix-cognito-email-trigger.sh --apply
#
# IMPORTANTE: UpdateUserPool en Cognito REEMPLAZA los campos no especificados.
# Este script SIEMPRE lee el estado actual y preserva LambdaConfig intacto.
# Aún así, se recomienda correr primero --dry-run y revisar el diff.

set -euo pipefail

REGION="${REGION:-us-east-1}"
USER_POOL_ID="${USER_POOL_ID:-us-east-1_9C7Bh7NS5}"
LAMBDA_NAME="${LAMBDA_NAME:-amplify-goDeluxe-christia-customEmailSenderlambda8-soKdx7ytqFaW}"
SMS_LAMBDA_NAME="${SMS_LAMBDA_NAME:-cognito-infobip-sms}"
KMS_KEY_ID="${KMS_KEY_ID:-arn:aws:kms:us-east-1:699167785952:key/c76e5a19-a16c-4247-a82f-1cca9f7017a5}"

MODE="dry-run"
[ "${1:-}" = "--apply" ] && MODE="apply"

PY=$(command -v python3 || command -v python)
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# Variables de archivos temporales (inicializadas vacías para el trap)
SHOW_PY=""
CALC_PY=""
VERIFY_PY=""
NEW_FILE=""
CURRENT_FILE=""
TMP_PAYLOAD=""

# ─── Helpers ─────────────────────────────────────────────────────────────
ok()    { printf "  \033[32m✓\033[0m %s\n" "$1"; }
warn()  { printf "  \033[33m!\033[0m %s\n" "$1"; }
err()   { printf "  \033[31m✗\033[0m %s\n" "$1"; }
info()  { printf "  · %s\n" "$1"; }

# ─── 1. Leer estado actual ──────────────────────────────────────────────
echo "Leyendo estado actual del User Pool $USER_POOL_ID..."

CURRENT_FILE=$(mktemp)
TMP_PAYLOAD=$(mktemp)
trap 'rm -f "$CURRENT_FILE" "$TMP_PAYLOAD" "$SHOW_PY" "$CALC_PY" "$VERIFY_PY" "$NEW_FILE"' EXIT

aws cognito-idp describe-user-pool \
  --user-pool-id "$USER_POOL_ID" \
  --region "$REGION" > "$CURRENT_FILE" 2>/dev/null || {
  err "No se pudo describir el User Pool. Abortando."
  exit 1
}

# ─── 2. Mostrar estado actual ──────────────────────────────────────────
SHOW_PY="${TMPDIR:-/tmp}/fix-cognito-show-$$.py"
cat > "$SHOW_PY" <<'PYEOF'
import json, os, sys
with open(os.environ['CURRENT_FILE']) as f:
    d = json.load(f)
p = d.get('UserPool', {})
ava = p.get('AutoVerifiedAttributes') or []
afa = p.get('Policies', {}).get('SignInPolicy', {}).get('AllowedFirstAuthFactors') or []
lc = p.get('LambdaConfig') or {}
sms = p.get('SmsConfiguration') or {}
print(f"  · AutoVerifiedAttributes actual:   {ava}")
print(f"  · AllowedFirstAuthFactors actual: {afa}")
print(f"  · CustomEmailSender:               {lc.get('CustomEmailSender',{}).get('LambdaArn','<unset>')}")
print(f"  · CustomSMSSender:                 {lc.get('CustomSMSSender',{}).get('LambdaArn','<unset>')}")
print(f"  · KMSKeyID:                        {lc.get('KMSKeyID','<unset>')}")
print(f"  · SMS SnsCallerArn:                {sms.get('SnsCallerArn','<unset>')}")
print(f"  · SMS SnsRegion:                   {sms.get('SnsRegion','<unset>')}")
print(f"  · SmsConfigurationFailure:         {p.get('SmsConfigurationFailure','<none>')}")
PYEOF

USER_POOL_ID="$USER_POOL_ID" \
  REGION="$REGION" LAMBDA_NAME="$LAMBDA_NAME" \
  SMS_LAMBDA_NAME="$SMS_LAMBDA_NAME" KMS_KEY_ID="$KMS_KEY_ID" \
  ACCOUNT_ID="$ACCOUNT_ID" CURRENT_FILE="$CURRENT_FILE" \
  "$PY" "$SHOW_PY"
rm -f "$SHOW_PY"
echo

# ─── 3. Calcular desired state y mostrar diff ──────────────────────────
CALC_PY="${TMPDIR:-/tmp}/fix-cognito-calc-$$.py"
cat > "$CALC_PY" <<'PYEOF'
import json, os, sys

with open(os.environ['CURRENT_FILE']) as f:
    d = json.load(f)
p = d.get('UserPool', {})

# Estado actual
cur_ava = p.get('AutoVerifiedAttributes') or []
cur_afa = p.get('Policies', {}).get('SignInPolicy', {}).get('AllowedFirstAuthFactors') or []
cur_lc = p.get('LambdaConfig') or {}
sms = p.get('SmsConfiguration') or {}

# Verificar SMS config válida
has_sms = bool(sms.get('SnsCallerArn') and sms.get('SnsRegion'))
sms_failure = p.get('SmsConfigurationFailure')

# Estado deseado
desired_ava = sorted(set(cur_ava) | {'email'})
desired_afa = set(cur_afa) | {'PASSWORD', 'EMAIL_OTP'}
if has_sms and not sms_failure:
    desired_afa.add('SMS_OTP')
desired_afa = sorted(desired_afa)

# LambdaConfig deseado: preservar existente, completar defaults
desired_lc = {}
if cur_lc.get('CustomEmailSender'):
    desired_lc['CustomEmailSender'] = cur_lc['CustomEmailSender']
else:
    desired_lc['CustomEmailSender'] = {
        'LambdaVersion': 'V1_0',
        'LambdaArn': f"arn:aws:lambda:{os.environ['REGION']}:{os.environ['ACCOUNT_ID']}:function:{os.environ['LAMBDA_NAME']}"
    }
if cur_lc.get('CustomSMSSender'):
    desired_lc['CustomSMSSender'] = cur_lc['CustomSMSSender']
else:
    desired_lc['CustomSMSSender'] = {
        'LambdaVersion': 'V1_0',
        'LambdaArn': f"arn:aws:lambda:{os.environ['REGION']}:{os.environ['ACCOUNT_ID']}:function:{os.environ['SMS_LAMBDA_NAME']}"
    }
if cur_lc.get('KMSKeyID'):
    desired_lc['KMSKeyID'] = cur_lc['KMSKeyID']
else:
    desired_lc['KMSKeyID'] = os.environ['KMS_KEY_ID']

# Diff
print("═══════════════════════════════════════════════════════════════")
print(" Cambios a aplicar")
print("═══════════════════════════════════════════════════════════════")

added_ava = sorted(set(desired_ava) - set(cur_ava))
added_afa = sorted(set(desired_afa) - set(cur_afa))

if added_ava:
    print(f"  AutoVerifiedAttributes:    + {added_ava}")
else:
    print(f"  AutoVerifiedAttributes:    sin cambios ({cur_ava})")

if added_afa:
    print(f"  AllowedFirstAuthFactors:   + {added_afa}")
else:
    print(f"  AllowedFirstAuthFactors:   sin cambios ({cur_afa})")

# Chequear si LambdaConfig cambia
lc_changed = False
if not cur_lc:
    print(f"  LambdaConfig:              + (nuevo)")
    lc_changed = True
elif cur_lc.get('CustomEmailSender', {}).get('LambdaArn') != desired_lc['CustomEmailSender']['LambdaArn']:
    print(f"  LambdaConfig.CustomEmailSender: cambia")
    lc_changed = True
elif cur_lc.get('CustomSMSSender', {}).get('LambdaArn') != desired_lc['CustomSMSSender']['LambdaArn']:
    print(f"  LambdaConfig.CustomSMSSender:   cambia")
    lc_changed = True
elif cur_lc.get('KMSKeyID') != desired_lc['KMSKeyID']:
    print(f"  LambdaConfig.KMSKeyID:          cambia")
    lc_changed = True
else:
    print(f"  LambdaConfig:              sin cambios")

if sms_failure:
    print()
    print(f"  ⚠ SMS_OTP no se puede agregar: SmsConfigurationFailure={sms_failure}")
    print(f"    Solución: configurar SNS sandbox access o remover SmsConfiguration.")

if not added_ava and not added_afa and not lc_changed:
    print()
    print("  ✓ Nada que cambiar — el pool ya está bien configurado.")
print("═══════════════════════════════════════════════════════════════")
print()

# Escribir payload
payload = {
    'UserPoolId': os.environ['USER_POOL_ID'],
    'AutoVerifiedAttributes': desired_ava,
    'Policies': {
        'SignInPolicy': {
            'AllowedFirstAuthFactors': desired_afa
        }
    },
    'LambdaConfig': desired_lc
}
with open(os.environ['TMP_PAYLOAD'], 'w') as f:
    json.dump(payload, f, indent=2)
PYEOF

USER_POOL_ID="$USER_POOL_ID" \
  REGION="$REGION" LAMBDA_NAME="$LAMBDA_NAME" \
  SMS_LAMBDA_NAME="$SMS_LAMBDA_NAME" KMS_KEY_ID="$KMS_KEY_ID" \
  ACCOUNT_ID="$ACCOUNT_ID" MODE="$MODE" TMP_PAYLOAD="$TMP_PAYLOAD" \
  CURRENT_FILE="$CURRENT_FILE" \
  "$PY" "$CALC_PY"
rm -f "$CALC_PY"

# ─── 4. Aplicar (si --apply) ────────────────────────────────────────────
if [ "$MODE" = "apply" ]; then
  echo "Aplicando cambios..."
  echo
  info "Payload:"
  sed 's/^/    /' "$TMP_PAYLOAD"
  echo

  if aws cognito-idp update-user-pool \
       --cli-input-json "file://$TMP_PAYLOAD" \
       --region "$REGION" 2>&1; then
    ok "UpdateUserPool ejecutado"
  else
    err "UpdateUserPool falló. Abortando."
    exit 1
  fi

  echo
  echo "Verificando cambios..."
  sleep 2
  NEW_FILE=$(mktemp)
  aws cognito-idp describe-user-pool --user-pool-id "$USER_POOL_ID" --region "$REGION" > "$NEW_FILE" 2>/dev/null

  VERIFY_PY="${TMPDIR:-/tmp}/fix-cognito-verify-$$.py"
  cat > "$VERIFY_PY" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
p = d.get('UserPool', {})
ava = p.get('AutoVerifiedAttributes') or []
afa = p.get('Policies', {}).get('SignInPolicy', {}).get('AllowedFirstAuthFactors') or []
lc = p.get('LambdaConfig') or {}
print(f'  · AutoVerifiedAttributes ahora:    {ava}')
print(f'  · AllowedFirstAuthFactors ahora:  {afa}')
print(f'  · CustomEmailSender:               {lc.get("CustomEmailSender",{}).get("LambdaArn","<unset>")}')
print(f'  · CustomSMSSender:                 {lc.get("CustomSMSSender",{}).get("LambdaArn","<unset>")}')
print(f'  · KMSKeyID:                        {lc.get("KMSKeyID","<unset>")}')
PYEOF
  "$PY" "$VERIFY_PY" "$NEW_FILE"
  rm -f "$VERIFY_PY" "$NEW_FILE"
  echo
  ok "Si ves 'EMAIL_OTP' arriba, los correos de confirmación deberían llegar."
  ok "Prueba con: aws cognito-idp resend-confirmation-code --client-id <ID> --username <email>"
else
  echo "Modo: dry-run. Para aplicar los cambios ejecuta:"
  echo "  $0 --apply"
fi
