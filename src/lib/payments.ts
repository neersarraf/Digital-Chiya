import crypto from 'node:crypto';
import type { PaymentMethod } from '../utils/pricing.ts';

export interface PaymentGatewayAvailability {
  cod: { enabled: boolean; label: string };
  esewa: { enabled: boolean; configured: boolean; apiBase: string; directId: string; accountName: string };
  khalti: { enabled: boolean; configured: boolean; apiBase: string; directId: string; accountName: string };
  fonepay: { enabled: boolean; configured: boolean; merchantLabel: string; qrImageUrl: string; accountName: string };
  bankTransfer: { enabled: boolean; configured: boolean; details: string };
}

export function getPaymentGatewayAvailability(
  settings: Record<string, string>,
): PaymentGatewayAvailability {
  const esewaConfigured = Boolean(
    process.env['ESEWA_PRODUCT_CODE'] && process.env['ESEWA_SECRET_KEY'],
  );
  const khaltiConfigured = Boolean(process.env['KHALTI_SECRET_KEY']);
  const fonepayConfigured = Boolean(
    process.env['FONEPAY_MERCHANT_CODE'] && process.env['FONEPAY_SECRET_KEY'],
  );
  const accountName = settings['payment_account_name'] || 'Siya Chiya Birgunj';

  return {
    cod: {
      enabled: settings['enable_cod'] !== 'false',
      label: 'Cash on Delivery (Birgunj Doorstep)',
    },
    esewa: {
      enabled: settings['enable_esewa'] !== 'false',
      configured: esewaConfigured,
      apiBase: process.env['ESEWA_API_BASE'] || 'https://rc-epay.esewa.com.np',
      directId: settings['esewa_id'] || '',
      accountName,
    },
    khalti: {
      enabled: settings['enable_khalti'] !== 'false',
      configured: khaltiConfigured,
      apiBase: process.env['KHALTI_API_BASE'] || 'https://a.khalti.com/api/v2',
      directId: settings['khalti_id'] || '',
      accountName,
    },
    fonepay: {
      enabled: settings['enable_fonepay_qr'] !== 'false',
      configured: fonepayConfigured,
      merchantLabel: settings['fonepay_merchant_label'] || 'Siya Chiya Birgunj',
      qrImageUrl: settings['payment_qr_image'] || '',
      accountName,
    },
    bankTransfer: {
      enabled: settings['enable_bank_transfer'] !== 'false',
      configured: Boolean(settings['bank_transfer_details']),
      details:
        settings['bank_transfer_details'] ||
        'Bank details can be updated anytime in Admin Settings.',
    },
  };
}

export function generateTransactionRef(orderNumber: string, method: PaymentMethod): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${method}-${orderNumber}-${rand}`;
}

/**
 * Generates an official eSewa ePay v2 signed payload using merchant HMAC-SHA256 secret.
 * Never fabricates paid status — returns signed form parameters for real eSewa redirect.
 */
export function buildEsewaPaymentRequest(params: {
  amountNpr: number;
  transactionUuid: string;
  successUrl: string;
  failureUrl: string;
}): {
  ready: boolean;
  message?: string;
  actionUrl?: string;
  fields?: Record<string, string>;
} {
  const productCode = process.env['ESEWA_PRODUCT_CODE'];
  const secretKey = process.env['ESEWA_SECRET_KEY'];
  const apiBase = process.env['ESEWA_API_BASE'] || 'https://rc-epay.esewa.com.np';

  if (!productCode || !secretKey) {
    return {
      ready: false,
      message:
        'eSewa merchant credentials (ESEWA_PRODUCT_CODE, ESEWA_SECRET_KEY) are not configured yet on the server. Your order is saved with Pending payment status.',
    };
  }

  const totalAmount = String(params.amountNpr);
  const signedFieldNames = 'total_amount,transaction_uuid,product_code';
  const signaturePayload = `total_amount=${totalAmount},transaction_uuid=${params.transactionUuid},product_code=${productCode}`;
  const signature = crypto
    .createHmac('sha256', secretKey)
    .update(signaturePayload)
    .digest('base64');

  return {
    ready: true,
    actionUrl: `${apiBase}/api/epay/main/v2/form`,
    fields: {
      amount: totalAmount,
      tax_amount: '0',
      total_amount: totalAmount,
      transaction_uuid: params.transactionUuid,
      product_code: productCode,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: params.successUrl,
      failure_url: params.failureUrl,
      signed_field_names: signedFieldNames,
      signature,
    },
  };
}

/**
 * Server-side eSewa v2 transaction verification call against eSewa status endpoint.
 */
export async function verifyEsewaTransaction(params: {
  transactionUuid: string;
  totalAmountNpr: number;
}): Promise<{ verified: boolean; status: string; gatewayRef?: string; raw?: unknown; error?: string }> {
  const productCode = process.env['ESEWA_PRODUCT_CODE'];
  const apiBase = process.env['ESEWA_API_BASE'] || 'https://rc-epay.esewa.com.np';
  if (!productCode) {
    return { verified: false, status: 'PENDING', error: 'eSewa merchant credentials not configured' };
  }

  const url = `${apiBase}/api/epay/transaction/status/?product_code=${encodeURIComponent(productCode)}&total_amount=${encodeURIComponent(String(params.totalAmountNpr))}&transaction_uuid=${encodeURIComponent(params.transactionUuid)}`;

  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    return { verified: false, status: 'FAILED', error: `eSewa status API returned ${res.status}` };
  }
  const data = (await res.json()) as { status?: string; ref_id?: string };
  if (data.status === 'COMPLETE') {
    return { verified: true, status: 'PAID', gatewayRef: data.ref_id, raw: data };
  }
  return { verified: false, status: data.status || 'PENDING', raw: data };
}

/**
 * Real Khalti ePayment v2 initiation using server-side KHALTI_SECRET_KEY.
 */
export async function initiateKhaltiPayment(params: {
  amountNpr: number;
  purchaseOrderId: string;
  purchaseOrderName: string;
  customerName: string;
  customerPhone: string;
  returnUrl: string;
  websiteUrl: string;
}): Promise<{
  ready: boolean;
  paymentUrl?: string;
  pidx?: string;
  message?: string;
}> {
  const secretKey = process.env['KHALTI_SECRET_KEY'];
  const apiBase = process.env['KHALTI_API_BASE'] || 'https://a.khalti.com/api/v2';

  if (!secretKey) {
    return {
      ready: false,
      message:
        'Khalti merchant key (KHALTI_SECRET_KEY) is not configured yet on the server. Your order is saved with Pending payment status.',
    };
  }

  const res = await fetch(`${apiBase}/epayment/initiate/`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      return_url: params.returnUrl,
      website_url: params.websiteUrl,
      amount: Math.round(params.amountNpr * 100), // paisa
      purchase_order_id: params.purchaseOrderId,
      purchase_order_name: params.purchaseOrderName,
      customer_info: {
        name: params.customerName,
        phone: params.customerPhone,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return {
      ready: false,
      message: `Khalti initiation failed (${res.status}). ${errText.slice(0, 140)}`,
    };
  }

  const data = (await res.json()) as { pidx?: string; payment_url?: string };
  return {
    ready: Boolean(data.payment_url),
    pidx: data.pidx,
    paymentUrl: data.payment_url,
  };
}

/**
 * Server-side Khalti ePayment v2 lookup verification.
 */
export async function verifyKhaltiPayment(
  pidx: string,
  expectedAmountNpr?: number,
): Promise<{
  verified: boolean;
  status: string;
  gatewayRef?: string;
  raw?: unknown;
  error?: string;
}> {
  const secretKey = process.env['KHALTI_SECRET_KEY'];
  const apiBase = process.env['KHALTI_API_BASE'] || 'https://a.khalti.com/api/v2';

  if (!secretKey) {
    return { verified: false, status: 'PENDING', error: 'Khalti merchant key not configured' };
  }

  const res = await fetch(`${apiBase}/epayment/lookup/`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ pidx }),
  });

  if (!res.ok) {
    return { verified: false, status: 'FAILED', error: `Khalti lookup returned ${res.status}` };
  }
  const data = (await res.json()) as {
    status?: string;
    transaction_id?: string;
    total_amount?: number;
  };
  if (data.status === 'Completed') {
    if (
      expectedAmountNpr !== undefined &&
      Number(data.total_amount) !== Math.round(expectedAmountNpr * 100)
    ) {
      return {
        verified: false,
        status: 'FAILED',
        raw: data,
        error: 'Khalti paid amount does not match the order total.',
      };
    }
    return { verified: true, status: 'PAID', gatewayRef: data.transaction_id, raw: data };
  }
  return { verified: false, status: data.status || 'PENDING', raw: data };
}
