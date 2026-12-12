export const STATUS_THEME = {
  SCHEDULED: {
    bg: '#EDF2FF',
    fg: '#4C6EF5',
    icon: 'event',
  },
  PENDING: {
    bg: '#FFF4D6',
    fg: '#8A5A00',
    icon: 'schedule',
  },
  ACCEPTED: {
    bg: '#E8F1FF',
    fg: '#165DCC',
    icon: 'local-taxi',
  },
  COMPLETED: {
    bg: '#E7F8EF',
    fg: '#0F8A4B',
    icon: 'check-circle',
  },
  ARRIVED: {
    bg: '#E8F1FF',
    fg: '#165DCC',
    icon: 'person-pin',
  },
  IN_PROGRESS: {
    bg: '#E7F8EF',
    fg: '#0F8A4B',
    icon: 'directions-car',
  },
  CANCELLED: {
    bg: '#FDECEC',
    fg: '#C53030',
    icon: 'cancel',
  },
  UNKNOWN: {
    bg: '#F2F2F7',
    fg: '#636366',
    icon: 'help-outline',
  },
};

export const STATUS_FALLBACK = STATUS_THEME.UNKNOWN;
