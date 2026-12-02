export const normalizePhoneDigits = (rawPhone) => {
  if (!rawPhone) return '';
  let digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  return digits;
};

const getPlaceholders = (text = '') => {
  const matches = [...text.matchAll(/\{\{(\d+)\}\}/g)];
  const uniqueNums = [...new Set(matches.map((m) => parseInt(m[1], 10)))].sort((a, b) => a - b);
  return uniqueNums;
};

export const extractTemplateDetails = (template) => {
  if (!template) {
    return {
      headerText: '',
      bodyText: '',
      footerText: '',
      headerPlaceholders: [],
      bodyPlaceholders: [],
    };
  }

  const components = template.components || [];
  const headerComp = components.find((c) => c.type === 'HEADER' && c.format === 'TEXT');
  const bodyComp = components.find((c) => c.type === 'BODY');
  const footerComp = components.find((c) => c.type === 'FOOTER');

  const headerText = headerComp?.text || '';
  const bodyText = bodyComp?.text || '';
  const footerText = footerComp?.text || '';

  return {
    headerText,
    bodyText,
    footerText,
    headerPlaceholders: getPlaceholders(headerText),
    bodyPlaceholders: getPlaceholders(bodyText),
  };
};

export const fillTemplateText = (text = '', params = []) => {
  return text.replace(/\{\{(\d+)\}\}/g, (match, numStr) => {
    const idx = parseInt(numStr, 10) - 1;
    const val = params[idx];
    return val !== undefined && String(val).trim() !== '' ? String(val) : match;
  });
};

export const renderTemplatePreview = (template, headerParams = [], bodyParams = []) => {
  const { headerText, bodyText, footerText } = extractTemplateDetails(template);
  const parts = [];
  if (headerText) parts.push(fillTemplateText(headerText, headerParams));
  if (bodyText) parts.push(fillTemplateText(bodyText, bodyParams));
  if (footerText) parts.push(footerText);
  return parts.join('\n\n');
};

export const getStatusBadgeStyle = (status) => {
  switch (status) {
    case 'read':
      return 'bg-sky-50 text-sky-600 border-sky-200';
    case 'delivered':
      return 'bg-emerald-50 text-emerald-600 border-emerald-200';
    case 'sent':
      return 'bg-amber-50 text-amber-600 border-amber-200';
    case 'received':
      return 'bg-indigo-50 text-indigo-600 border-indigo-200';
    case 'failed':
      return 'bg-red-50 text-red-600 border-red-200';
    default:
      return 'bg-gray-50 text-gray-600 border-gray-200';
  }
};

export const getNextServiceInfo = (customer) => {
  if (!customer) return { serviceLabel: '', serviceDateFormatted: '', serviceDateObj: null };
  const isACMC = Boolean(customer.isACMC);
  const isOutside = customer.customerType === 'Outside Customer';
  if (isOutside && !isACMC) {
    return { serviceLabel: '', serviceDateFormatted: '', serviceDateObj: null };
  }
  const rawServices = isACMC ? customer.acmcServicesCompleted : customer.servicesCompleted;
  const services = Array.isArray(rawServices) && rawServices.length > 0
    ? rawServices
    : [false, false, false];
  const nextIdx = services.findIndex((status) => !status);
  if (nextIdx === -1) {
    return { serviceLabel: '', serviceDateFormatted: '', serviceDateObj: null };
  }
  const baseDateVal = isACMC ? customer.acmcStartDate : customer.dateOfInstallationOrService;
  if (!baseDateVal) {
    return { serviceLabel: '', serviceDateFormatted: '', serviceDateObj: null };
  }
  const due = new Date(baseDateVal);
  if (isNaN(due.getTime())) {
    return { serviceLabel: '', serviceDateFormatted: '', serviceDateObj: null };
  }
  due.setMonth(due.getMonth() + [4, 8, 12][nextIdx]);
  const serviceLabel = isACMC ? `ACMC Service ${nextIdx + 1}` : `Service ${nextIdx + 1}`;
  const serviceDateFormatted = due.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return { serviceLabel, serviceDateFormatted, serviceDateObj: due };
};

const KNOWN_TEMPLATE_BODY_LABELS = {
  customer_welcome_registration: ['Customer Name', 'Product & Model', 'Card Number'],
  service_schedule_reminder: [
    'Customer Name',
    'Product & Model',
    'Card Number',
    'Next Service',
    'Service Due Date',
  ],
};

const inferLabelFromText = (text, num) => {
  const token = `{{${num}}}`;
  const pos = text.indexOf(token);
  if (pos === -1) return `Field ${num}`;

  const before = text.slice(Math.max(0, pos - 40), pos).toLowerCase();
  const after = text.slice(pos + token.length, pos + token.length + 40).toLowerCase();

  if (/\b(hello|hi|dear)\b/.test(before)) return 'Customer Name';
  if (/card\s*no/.test(before)) return 'Card Number';
  if (/scheduled\s*for/.test(before)) return 'Service Due Date';
  if (/is\s*scheduled\s*for/.test(after)) return 'Next Service';
  if (/regarding\s*your/.test(before) || /your\s*\*?$/.test(before) && /card\s*no/.test(after)) {
    return 'Product & Model';
  }
  if (/mobile|phone/.test(before)) return 'Mobile Number';
  if (/date/.test(before)) return 'Date';
  return `Field ${num}`;
};

export const getTemplateFieldLabels = (template) => {
  const details = extractTemplateDetails(template);
  const knownLabels = template?.name ? KNOWN_TEMPLATE_BODY_LABELS[template.name] : null;

  return {
    headerLabels: details.headerPlaceholders.map((num) =>
      inferLabelFromText(details.headerText, num)
    ),
    bodyLabels: details.bodyPlaceholders.map((num, idx) =>
      knownLabels?.[idx] || inferLabelFromText(details.bodyText, num)
    ),
  };
};

export const buildCustomerPresets = (customer) => {
  const name = customer?.userName || 'Valued Customer';
  const product = customer?.productNameAndModel || 'RO Water Purifier';
  const cardNo = customer?.cardNumber || 'N/A';
  const isACMC = Boolean(customer?.isACMC);
  const { serviceLabel, serviceDateFormatted } = getNextServiceInfo(customer);
  const serviceClause = serviceLabel && serviceDateFormatted
    ? `Your *${serviceLabel}* is due on *${serviceDateFormatted}*`
    : 'Your scheduled service is due';

  return [
    {
      label: 'Service Reminder',
      text: `Hello *${name}*, this is Energy Enterprises Chennai. ${serviceClause} for *${product}* (Card No: *${cardNo}*). Please contact +91 95000 00864 or +91 95517 22266 to confirm a convenient visit slot. (Do not reply to this automated number.)`,
    },
    {
      label: isACMC ? 'ACMC Renewal' : 'AMC / Warranty Renewal',
      text: `Hello *${name}*, greetings from Energy Enterprises Chennai! Your ${isACMC ? 'ACMC contract' : '1-year warranty'} for *${product}* (Card No: *${cardNo}*) is expiring/expired. Please contact +91 95000 00864 or +91 95517 22266 to renew your ACMC plan. (Do not reply to this automated number.)`,
    },
    {
      label: 'General Follow-up',
      text: `Hello *${name}*, thank you for choosing Energy Enterprises Chennai for your *${product}* (Card No: *${cardNo}*). For any assistance or filter service, please contact +91 95000 00864 or +91 95517 22266. (Do not reply to this automated number.)`,
    },
  ];
};
