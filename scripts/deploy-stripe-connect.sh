#!/bin/bash

# Script de despliegue automático para Stripe Connect
# Despliega cambios a recursos existentes de Amplify

set -e

# Colores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}=== Despliegue Automático Stripe Connect ===${NC}"
echo ""

# Configuración
REGION="us-east-1"
USER_POOL_ID="us-east-1_AcM4iAdY4"
APP_CLIENT_ID="vf43e1qv1sncte6vaeua7uifn"
APPSYNC_API_ID="ov7qznh255elpp4icgtkbqzmvi"
APPSYNC_ENDPOINT="https://${APPSYNC_API_ID}.appsync-api.${REGION}.amazonaws.com/graphql"

echo -e "${YELLOW}Configuración:${NC}"
echo "  Región: $REGION"
echo "  User Pool: $USER_POOL_ID"
echo "  AppSync: $APPSYNC_API_ID"
echo ""

# Paso 1: Verificar AWS CLI
echo -e "${YELLOW}Paso 1: Verificando AWS CLI...${NC}"
if ! command -v aws &> /dev/null; then
    echo -e "${RED}Error: AWS CLI no está instalado${NC}"
    exit 1
fi
echo -e "${GREEN}✓ AWS CLI instalado${NC}"
echo ""

# Paso 2: Verificar credenciales
echo -e "${YELLOW}Paso 2: Verificando credenciales AWS...${NC}"
if ! aws sts get-caller-identity --region $REGION &> /dev/null; then
    echo -e "${RED}Error: Credenciales AWS no configuradas o inválidas${NC}"
    exit 1
fi
echo -e "${GREEN}✓ Credenciales válidas${NC}"
echo ""

# Paso 3: Buscar Lambda createPaymentIntent
echo -e "${YELLOW}Paso 3: Buscando Lambda createPaymentIntent...${NC}"
LAMBDA_NAME=$(aws lambda list-functions --region $REGION --query "Functions[?contains(FunctionName, 'createPaymentIntent')].FunctionName" --output text 2>/dev/null | head -n 1)

if [ -z "$LAMBDA_NAME" ]; then
    echo -e "${RED}Error: No se encontró Lambda createPaymentIntent${NC}"
    echo "Busca manualmente en AWS Console y actualiza la variable LAMBDA_NAME en este script"
    exit 1
fi
echo -e "${GREEN}✓ Lambda encontrado: $LAMBDA_NAME${NC}"
echo ""

# Paso 4: Compilar TypeScript con esbuild (bundles deps into single file)
echo -e "${YELLOW}Paso 4: Compilando TypeScript con esbuild...${NC}"
BUILD_DIR="/tmp/stripe-connect-deploy-$$"
mkdir -p $BUILD_DIR

# Compilar handler principal (self-contained bundle)
npx esbuild amplify/functions/createPaymentIntent/handler.ts \
    --bundle \
    --platform=node \
    --target=node22 \
    --outfile=$BUILD_DIR/createPaymentIntent/index.js \
    --external:aws-lambda \
    --format=cjs 2>&1 | grep -v "Warning" || true

# Compilar weekly payouts
npx esbuild amplify/functions/processWeeklyPayouts/handler.ts \
    --bundle \
    --platform=node \
    --target=node22 \
    --outfile=$BUILD_DIR/processWeeklyPayouts/index.js \
    --external:aws-lambda \
    --format=cjs 2>&1 | grep -v "Warning" || true

echo -e "${GREEN}✓ TypeScript compilado con esbuild${NC}"
echo ""

# Paso 5: Crear ZIPs
echo -e "${YELLOW}Paso 5: Creando archivos ZIP...${NC}"
cd $BUILD_DIR/createPaymentIntent
zip -q -r ../createPaymentIntent.zip index.js
cd $BUILD_DIR/processWeeklyPayouts
zip -q -r ../processWeeklyPayouts.zip index.js
cd - > /dev/null
echo -e "${GREEN}✓ ZIPs creados${NC}"
echo ""

# Paso 6: Actualizar Lambda createPaymentIntent
echo -e "${YELLOW}Paso 6: Actualizando Lambda createPaymentIntent...${NC}"
aws lambda update-function-code \
    --function-name $LAMBDA_NAME \
    --zip-file fileb://$BUILD_DIR/createPaymentIntent.zip \
    --region $REGION \
    --publish > /dev/null

echo "Esperando actualización..."
aws lambda wait function-updated \
    --function-name $LAMBDA_NAME \
    --region $REGION

echo -e "${GREEN}✓ Lambda actualizado${NC}"
echo ""

# Paso 7: Verificar variables de entorno del Lambda
echo -e "${YELLOW}Paso 7: Verificando variables de entorno...${NC}"
ENV_VARS=$(aws lambda get-function-configuration \
    --function-name $LAMBDA_NAME \
    --region $REGION \
    --query 'Environment.Variables' \
    --output json)

REQUIRED_VARS=("STRIPE_SECRET_KEY" "GRAPHQL_ENDPOINT" "GRAPHQL_API_KEY" "COGNITO_USER_POOL_ID")
MISSING_VARS=()

for var in "${REQUIRED_VARS[@]}"; do
    if ! echo "$ENV_VARS" | grep -q "\"$var\""; then
        MISSING_VARS+=("$var")
    fi
done

if [ ${#MISSING_VARS[@]} -gt 0 ]; then
    echo -e "${YELLOW}Advertencia: Faltan variables de entorno: ${MISSING_VARS[*]}${NC}"
    echo "Configúralas manualmente en AWS Console"
else
    echo -e "${GREEN}✓ Variables de entorno configuradas${NC}"
fi
echo ""

# Paso 8: Crear Lambda processWeeklyPayouts
echo -e "${YELLOW}Paso 8: Creando Lambda processWeeklyPayouts...${NC}"
NEW_LAMBDA_NAME="godeluxe-processWeeklyPayouts"

# Verificar si ya existe
if aws lambda get-function --function-name $NEW_LAMBDA_NAME --region $REGION &> /dev/null; then
    echo "Lambda ya existe, actualizando código..."
    aws lambda update-function-code \
        --function-name $NEW_LAMBDA_NAME \
        --zip-file fileb://$BUILD_DIR/processWeeklyPayouts.zip \
        --region $REGION \
        --publish > /dev/null
    
    echo "Esperando actualización..."
    aws lambda wait function-updated \
        --function-name $NEW_LAMBDA_NAME \
        --region $REGION
else
    echo "Creando nuevo Lambda..."
    
    # Crear rol IAM para el Lambda
    ROLE_NAME="godeluxe-processWeeklyPayouts-role"
    
    # Verificar si el rol existe
    if aws iam get-role --role-name $ROLE_NAME &> /dev/null; then
        ROLE_ARN=$(aws iam get-role --role-name $ROLE_NAME --query 'Role.Arn' --output text)
    else
        echo "Creando rol IAM..."
        aws iam create-role \
            --role-name $ROLE_NAME \
            --assume-role-policy-document '{
                "Version": "2012-10-17",
                "Statement": [{
                    "Effect": "Allow",
                    "Principal": {"Service": "lambda.amazonaws.com"},
                    "Action": "sts:AssumeRole"
                }]
            }' > /dev/null
        
        # Adjuntar políticas básicas
        aws iam attach-role-policy \
            --role-name $ROLE_NAME \
            --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
        
        # Esperar a que el rol esté disponible
        echo "Esperando propagación del rol..."
        sleep 10
        
        ROLE_ARN=$(aws iam get-role --role-name $ROLE_NAME --query 'Role.Arn' --output text)
    fi
    
    # Crear Lambda
    aws lambda create-function \
        --function-name $NEW_LAMBDA_NAME \
        --runtime nodejs20.x \
        --role $ROLE_ARN \
        --handler handler.handler \
        --zip-file fileb://$BUILD_DIR/processWeeklyPayouts.zip \
        --timeout 300 \
        --memory-size 256 \
        --region $REGION \
        --environment "Variables={GRAPHQL_ENDPOINT=$APPSYNC_ENDPOINT,GRAPHQL_API_KEY=da2-wmrah4mvibgjjjkhjrepkqmp4e,PLATFORM_FEE_BPS=1200}" \
        > /dev/null
    
    echo "Esperando creación..."
    aws lambda wait function-active \
        --function-name $NEW_LAMBDA_NAME \
        --region $REGION
fi

echo -e "${GREEN}✓ Lambda processWeeklyPayouts configurado${NC}"
echo ""

# Paso 9: Agregar permisos al rol del Lambda
echo -e "${YELLOW}Paso 9: Configurando permisos IAM...${NC}"
ROLE_ARN=$(aws lambda get-function --function-name $NEW_LAMBDA_NAME --region $REGION --query 'Configuration.Role' --output text)
ROLE_NAME=$(echo $ROLE_ARN | sed 's/.*role\///')

# Crear política inline para AppSync
POLICY_NAME="AppSyncAccess"
aws iam put-role-policy \
    --role-name $ROLE_NAME \
    --policy-name $POLICY_NAME \
    --policy-document '{
        "Version": "2012-10-17",
        "Statement": [{
            "Effect": "Allow",
            "Action": ["appsync:GraphQL"],
            "Resource": "*"
        }]
    }' 2>/dev/null || echo "Política ya existe"

echo -e "${GREEN}✓ Permisos configurados${NC}"
echo ""

# Paso 10: Crear regla EventBridge
echo -e "${YELLOW}Paso 10: Creando regla EventBridge...${NC}"
RULE_NAME="godeluxe-weekly-payouts"

# Verificar si ya existe
if aws events describe-rule --name $RULE_NAME --region $REGION &> /dev/null; then
    echo "Regla ya existe, actualizando..."
else
    aws events put-rule \
        --name $RULE_NAME \
        --schedule-expression "cron(0 0 ? * MON *)" \
        --description "Processes weekly driver payouts every Monday at 00:00 UTC" \
        --region $REGION
fi

# Agregar target
LAMBDA_ARN=$(aws lambda get-function --function-name $NEW_LAMBDA_NAME --region $REGION --query 'Configuration.FunctionArn' --output text)

aws events put-targets \
    --rule $RULE_NAME \
    --targets "Id=1,Arn=$LAMBDA_ARN" \
    --region $REGION

# Dar permisos a EventBridge para invocar el Lambda
aws lambda add-permission \
    --function-name $NEW_LAMBDA_NAME \
    --statement-id EventBridgeInvoke \
    --action lambda:InvokeFunction \
    --principal events.amazonaws.com \
    --source-arn "arn:aws:events:$REGION:$(aws sts get-caller-identity --query Account --output text):rule/$RULE_NAME" \
    --region $REGION 2>/dev/null || echo "Permiso ya existe"

echo -e "${GREEN}✓ Regla EventBridge configurada${NC}"
echo ""

# Paso 11: Verificar Schema de AppSync
echo -e "${YELLOW}Paso 11: Verificando Schema de AppSync...${NC}"
RESULT=$(curl -s -X POST $APPSYNC_ENDPOINT \
    -H "Content-Type: application/json" \
    -H "x-api-key: da2-wmrah4mvibgjjjkhjrepkqmp4e" \
    -d '{
        "query": "query { __type(name: \"Provider\") { fields { name } } }"
    }')

if echo "$RESULT" | grep -q "pendingPayoutCents"; then
    echo -e "${GREEN}✓ Schema actualizado con campos de Stripe Connect${NC}"
else
    echo -e "${YELLOW}Advertencia: Schema no tiene los campos nuevos${NC}"
    echo "Actualiza manualmente el schema en AWS Console"
fi
echo ""

# Paso 12: Limpiar
echo -e "${YELLOW}Paso 12: Limpiando archivos temporales...${NC}"
rm -rf $BUILD_DIR
echo -e "${GREEN}✓ Limpieza completada${NC}"
echo ""

# Resumen
echo -e "${GREEN}=== Despliegue Completado ===${NC}"
echo ""
echo "Recursos actualizados:"
echo "  • Lambda createPaymentIntent: $LAMBDA_NAME"
echo "  • Lambda processWeeklyPayouts: $NEW_LAMBDA_NAME"
echo "  • Regla EventBridge: $RULE_NAME (ejecuta cada lunes 00:00 UTC)"
echo ""
echo "Próximos pasos manuales:"
echo "  1. Actualizar schema de AppSync con los nuevos campos de Provider"
echo "  2. Configurar webhooks en Stripe Dashboard"
echo "  3. Probar el flujo completo"
echo ""
echo -e "${GREEN}¡Listo!${NC}"
