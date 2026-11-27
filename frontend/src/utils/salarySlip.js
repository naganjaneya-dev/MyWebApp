const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const asNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const displayDate = (value, options = { dateStyle: 'medium' }) => {
  if (!value) return '—';
  const normalised = String(value).slice(0, 10);
  const parsed = new Date(`${normalised}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, options).format(parsed);
};

const displayMonth = (value) => displayDate(value, { month: 'long', year: 'numeric' });

const paymentMethod = (value) => ({
  BANK_TRANSFER: 'Bank transfer',
  UPI: 'UPI',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  OTHER: 'Other',
}[value] || String(value || '—'));

const moneyRow = (label, value, formatCurrency) => `
  <tr>
    <td>${escapeHtml(label)}</td>
    <td>${escapeHtml(formatCurrency(asNumber(value)))}</td>
  </tr>`;

export function openSalarySlip(slip, formatCurrency) {
  const payslipWindow = window.open('', '_blank', 'width=960,height=900');
  if (!payslipWindow) return false;

  payslipWindow.opener = null;
  const isPaid = slip.is_paid ?? Boolean(slip.payment_id);
  const earnings = [
    ['Basic pay', slip.basic_salary],
    ['House rent allowance', slip.house_rent_allowance],
    ['Conveyance allowance', slip.conveyance_allowance],
    ['Special allowance', slip.special_allowance],
    ['Other allowance', slip.other_allowance],
  ];
  const deductions = [
    ['Employee EPF contribution', slip.employee_pf],
    ['Employee ESI contribution', slip.employee_esi],
    ['Professional tax', slip.professional_tax],
    ['Income tax (TDS)', slip.income_tax_tds],
    ['Other deductions', slip.other_deductions],
  ];
  const receiptId = String(slip.payment_id || '').slice(0, 8).toUpperCase()
    || `SALARY-${String(slip.salary_month || '').replaceAll('-', '')}`;
  const reference = slip.transaction_reference ? ` · Ref. ${escapeHtml(slip.transaction_reference)}` : '';
  const notes = slip.notes ? `<div class="note"><strong>Payroll note:</strong> ${escapeHtml(slip.notes)}</div>` : '';
  const paymentDetails = isPaid
    ? `<div class="payment"><strong>Payment confirmation:</strong> ${escapeHtml(formatCurrency(asNumber(slip.paid_amount ?? slip.net_pay)))} paid by ${escapeHtml(paymentMethod(slip.payment_method))}${reference}.</div>`
    : `<div class="payment pending"><strong>Payment pending:</strong> ${escapeHtml(formatCurrency(asNumber(slip.net_pay)))} is payable. This salary slip was generated on the 25th before payment was recorded.</div>`;

  payslipWindow.document.write(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Salary Slip · ${escapeHtml(displayMonth(slip.salary_month))}</title>
    <style>
      :root { color: #172033; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      * { box-sizing: border-box; }
      body { margin: 0; background: #eef2ff; padding: 32px 16px; }
      .page { width: min(100%, 820px); margin: 0 auto; overflow: hidden; background: #fff; border: 1px solid #dbe3f5; border-radius: 22px; box-shadow: 0 24px 70px rgba(30, 41, 59, .14); }
      .header { display: flex; justify-content: space-between; gap: 24px; padding: 34px 38px; color: white; background: linear-gradient(120deg, #312e81, #4f46e5 55%, #7c3aed); }
      .school { font-size: 12px; font-weight: 800; letter-spacing: .13em; text-transform: uppercase; opacity: .84; }
      h1 { margin: 8px 0 4px; font-size: 30px; letter-spacing: -.03em; }
      .period { margin: 0; font-size: 15px; opacity: .88; }
      .slip-number { align-self: flex-start; padding: 10px 13px; border: 1px solid rgba(255,255,255,.4); border-radius: 10px; font-size: 12px; font-weight: 700; letter-spacing: .08em; }
      .content { padding: 28px 38px 36px; }
      .employee-grid, .summary { display: grid; gap: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .employee-card, .summary-card { padding: 15px 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #f8fafc; }
      .label { color: #64748b; font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
      .value { margin-top: 6px; color: #0f172a; font-size: 14px; font-weight: 700; overflow-wrap: anywhere; }
      .section-title { margin: 29px 0 12px; color: #0f172a; font-size: 16px; font-weight: 800; }
      .table-grid { display: grid; gap: 20px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .ledger { width: 100%; border-collapse: collapse; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
      .ledger th { padding: 12px 14px; background: #f1f5f9; color: #334155; text-align: left; font-size: 12px; }
      .ledger th:last-child, .ledger td:last-child { text-align: right; }
      .ledger td { padding: 10px 14px; border-top: 1px solid #e2e8f0; color: #475569; font-size: 13px; }
      .ledger tr.total td { color: #0f172a; font-weight: 800; background: #fafcff; }
      .summary { margin-top: 20px; grid-template-columns: 1fr 1fr 1.18fr; }
      .summary-card.net { color: #fff; border-color: #4338ca; background: #4338ca; }
      .summary-card.net .label { color: #c7d2fe; }
      .summary-card.net .value { color: #fff; font-size: 21px; }
      .summary-card .value { font-size: 17px; }
      .payment { margin-top: 22px; padding: 15px 16px; border: 1px solid #c7d2fe; border-radius: 12px; color: #3730a3; background: #eef2ff; font-size: 13px; }
      .payment.pending { border-color: #fcd34d; color: #92400e; background: #fffbeb; }
      .note { margin-top: 14px; padding: 14px 16px; border-left: 3px solid #818cf8; color: #475569; background: #f8fafc; font-size: 13px; }
      .footer { margin-top: 30px; padding-top: 16px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 11px; text-align: center; }
      .actions { width: min(100%, 820px); margin: 18px auto 0; display: flex; justify-content: flex-end; }
      .print { border: 0; border-radius: 10px; padding: 11px 16px; color: #fff; background: #4338ca; cursor: pointer; font: inherit; font-weight: 800; }
      @media (max-width: 620px) { body { padding: 0; background: #fff; } .page { border: 0; border-radius: 0; box-shadow: none; } .header, .content { padding: 25px 20px; } .header { align-items: flex-start; flex-direction: column; } .employee-grid, .summary, .table-grid { grid-template-columns: 1fr; } .actions { padding: 12px 20px; } }
      @media print { body { padding: 0; background: #fff; } .page { width: 100%; border: 0; border-radius: 0; box-shadow: none; } .actions { display: none; } }
    </style>
  </head>
  <body>
    <main class="page">
      <header class="header">
        <div>
          <div class="school">${escapeHtml(slip.school_name || 'Education Academy')}</div>
          <h1>Salary Slip</h1>
          <p class="period">Payroll period · ${escapeHtml(displayMonth(slip.salary_month))}</p>
        </div>
        <div class="slip-number">SLIP #${escapeHtml(receiptId)}</div>
      </header>
      <div class="content">
        <div class="employee-grid">
          <div class="employee-card"><div class="label">Employee</div><div class="value">${escapeHtml(slip.employee_name || 'Employee')}</div></div>
          <div class="employee-card"><div class="label">Employee ID</div><div class="value">${escapeHtml(slip.employee_number || '—')}</div></div>
          <div class="employee-card"><div class="label">Designation</div><div class="value">${escapeHtml(slip.designation || 'Teacher')}</div></div>
          <div class="employee-card"><div class="label">Academic year</div><div class="value">${escapeHtml(slip.academic_year_name || '—')}</div></div>
          <div class="employee-card"><div class="label">${isPaid ? 'Payment date' : 'Slip generated'}</div><div class="value">${escapeHtml(isPaid ? displayDate(slip.payment_date) : displayDate(slip.salary_slip_generated_at))}</div></div>
          <div class="employee-card"><div class="label">${isPaid ? 'Paid through' : 'Payment status'}</div><div class="value">${escapeHtml(isPaid ? paymentMethod(slip.payment_method) : 'Pending')}</div></div>
        </div>
        <h2 class="section-title">Earnings and deductions</h2>
        <div class="table-grid">
          <table class="ledger"><thead><tr><th>Earnings</th><th>Amount</th></tr></thead><tbody>
            ${earnings.map(([label, value]) => moneyRow(label, value, formatCurrency)).join('')}
            <tr class="total"><td>Gross earnings</td><td>${escapeHtml(formatCurrency(asNumber(slip.gross_earnings)))}</td></tr>
          </tbody></table>
          <table class="ledger"><thead><tr><th>Deductions</th><th>Amount</th></tr></thead><tbody>
            ${deductions.map(([label, value]) => moneyRow(label, value, formatCurrency)).join('')}
            <tr class="total"><td>Total deductions</td><td>${escapeHtml(formatCurrency(asNumber(slip.total_deductions)))}</td></tr>
          </tbody></table>
        </div>
        <div class="summary">
          <div class="summary-card"><div class="label">Employer EPF + ESI</div><div class="value">${escapeHtml(formatCurrency(asNumber(slip.employer_contributions)))}</div></div>
          <div class="summary-card"><div class="label">Total employer cost</div><div class="value">${escapeHtml(formatCurrency(asNumber(slip.total_employer_cost)))}</div></div>
          <div class="summary-card net"><div class="label">${isPaid ? 'Net pay credited' : 'Net pay payable'}</div><div class="value">${escapeHtml(formatCurrency(asNumber(isPaid ? (slip.paid_amount ?? slip.net_pay) : slip.net_pay)))}</div></div>
        </div>
        ${paymentDetails}
        ${notes}
        <div class="footer">This is a computer-generated salary slip and does not require a signature.</div>
      </div>
    </main>
    <div class="actions"><button class="print" type="button" onclick="window.print()">Print or save as PDF</button></div>
  </body>
</html>`);
  payslipWindow.document.close();
  return true;
}
