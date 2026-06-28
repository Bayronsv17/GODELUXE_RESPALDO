const fs = require('fs');

const path = 'c:/GO DELUXE/DriverApp/src/i18n/index.ts';
let content = fs.readFileSync(path, 'utf8');

const enExtras = {
  wallet: {
    title: 'My Wallet',
    totalBalance: 'Total Balance',
    pendingFees: 'Pending cash fees:',
    weeklyDeposit: 'Automatic weekly deposit',
    weeklyDepositDesc: 'Positive balances are deposited every Monday.',
    trips: 'Trips',
    payouts: 'Payouts',
    today: 'Today',
    days7: '7 days',
    days30: '30 days',
    all: 'All',
    netEarnings: 'Net Earnings',
    fees: 'Fees',
    tripHistory: 'TRIP HISTORY',
    linkBank: 'Link bank account',
    linkBankDesc: 'Enable fast and direct withdrawals to your bank',
  },
  performance: {
    title: 'My Performance',
    daily: 'Daily',
    weekly: 'Weekly',
    monthly: 'Monthly',
    periodEarnings: 'PERIOD EARNINGS',
    tripsCompleted: '{{count}} trips completed in this period',
    level: 'STANDARD TIER',
    totalTrips: '{{count}} total trips',
    acceptanceRate: 'Acceptance Rate',
    minGoal: 'Min goal',
    cancellationRate: 'Cancellation Rate',
    maxLimit: 'Max limit',
    viewBenefits: 'View Tier benefits and rewards',
  },
  profile: {
    title: 'My Profile',
    verified: 'Verified',
    multiplier: 'MULTIPLIER',
    multiplierDesc: 'Factor applied to base fare',
    personalInfo: 'PERSONAL INFORMATION',
    phone: 'Phone',
    city: 'City',
    curp: 'CURP',
    vehicle: 'ASSOCIATED VEHICLE',
    model: 'Model',
  },
  chat: {
    supportTitle: 'GO DELUXE Support',
    supportSubtitle: '24/7 Support',
    tripChat: 'Trip Chat',
    encryption: 'END-TO-END AES-256 ENCRYPTION',
    noMessages: 'No messages yet',
    encryptionDesc1: 'All messages are end-to-end encrypted.',
    encryptionDesc2: 'Only you and the support team can read them.',
    typeMessage: 'Type a message...',
  }
};

const esExtras = {
  wallet: {
    title: 'Mi Billetera',
    totalBalance: 'Balance total',
    pendingFees: 'Comisiones efectivo pendientes:',
    weeklyDeposit: 'Deposito automatico semanal',
    weeklyDepositDesc: 'Los balances positivos se depositan cada lunes.',
    trips: 'Viajes',
    payouts: 'Depositos',
    today: 'Hoy',
    days7: '7 dias',
    days30: '30 dias',
    all: 'Todo',
    netEarnings: 'Ganancias netas',
    fees: 'Comisiones',
    tripHistory: 'HISTORIAL DE VIAJES',
    linkBank: 'Vincular cuenta bancaria',
    linkBankDesc: 'Activa los retiros rápidos y directos a tu banco',
  },
  performance: {
    title: 'Mi Rendimiento',
    daily: 'Diario',
    weekly: 'Semana',
    monthly: 'Mes',
    periodEarnings: 'GANANCIAS DEL PERIODO',
    tripsCompleted: '{{count}} viajes completados en este periodo',
    level: 'NIVEL ESTANDAR',
    totalTrips: '{{count}} viajes totales',
    acceptanceRate: 'Tasa de Aceptación',
    minGoal: 'Meta mínima',
    cancellationRate: 'Tasa de Cancelación',
    maxLimit: 'Límite máximo',
    viewBenefits: 'Ver beneficios y recompensas de Nivel',
  },
  profile: {
    title: 'Mi Perfil',
    verified: 'Verificado',
    multiplier: 'MULTIPLICADOR',
    multiplierDesc: 'Factor aplicado a la tarifa base',
    personalInfo: 'INFORMACIÓN PERSONAL',
    phone: 'Teléfono',
    city: 'Ciudad',
    curp: 'CURP',
    vehicle: 'VEHÍCULO ASOCIADO',
    model: 'Modelo',
  },
  chat: {
    supportTitle: 'Soporte GO DELUXE',
    supportSubtitle: 'Soporte 24/7',
    tripChat: 'Chat del Viaje',
    encryption: 'CIFRADO AES-256 EXTREMO A EXTREMO',
    noMessages: 'Sin mensajes aún',
    encryptionDesc1: 'Todos los mensajes están cifrados de extremo a extremo.',
    encryptionDesc2: 'Solo tú y el equipo de soporte pueden leerlos.',
    typeMessage: 'Escribe un mensaje...',
  }
};

function injectExtras(lang, data) {
  const marker = new RegExp('(' + lang + ': \\{\\s*translation: \\{)');
  const str = Object.entries(data).map(([key, val]) => \n         + key + :  + JSON.stringify(val, null, 2).replace(/\n/g, '\n        ') + ,).join('');
  content = content.replace(marker, '$1' + str);
}

injectExtras('en', enExtras);
injectExtras('es', esExtras);

fs.writeFileSync(path, content, 'utf8');
console.log('Success');