import { useEffect, useState } from 'react';
import APIClient from '../api/client';
import { FileText, Receipt, Users } from '../components/Icons';
import { isAdministratorRole, isBackOfficeRole, isFrontOfficeRole, normalizeRole } from '../utils/roles';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';

const statusLabels = {
  PENDING_FRONT_OFFICE: 'Front Office review',
  PENDING_BACK_OFFICE: 'Back Office approval',
  REJECTED_FRONT_OFFICE: 'Declined by Front Office',
  REJECTED_BACK_OFFICE: 'Declined by Back Office',
  APPROVED: 'Approved for purchase',
  PURCHASED: 'Purchased',
  BILL_SUBMITTED: 'Physical bill submitted',
  COMPLETED: 'Complete',
};

function dateLabel(value) {
  if (!value) return '';
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(parsed);
}

function todayInputValue() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

function errorMessage(error, fallback) {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).filter(Boolean).join(' ') || fallback;
  return typeof detail === 'string' && detail ? detail : fallback;
}

function Message({ type, text }) {
  return <div role={type === 'error' ? 'alert' : 'status'} className={`rounded-2xl border px-4 py-3 text-sm ${type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{text}</div>;
}

function roleLabel(value) {
  const role = String(value ?? '').toLowerCase().replaceAll('_', ' ');
  if (role === 'admin' || role === 'administrator' || role === 'principal') return 'Principal';
  return role.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function PurchasePanel({ onSubmit, saving }) {
  const [form, setForm] = useState({
    vendor_name: '',
    purchase_amount: '',
    purchase_date: todayInputValue(),
    bill_is_physical: false,
    note: '',
  });
  const setValue = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  return (
    <form onSubmit={(event) => { event.preventDefault(); onSubmit({ ...form, purchase_amount: Number(form.purchase_amount) }); }} className="mt-4 space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
      <h4 className="text-sm font-bold text-slate-900">Record the purchase</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-semibold text-slate-700">Vendor (optional)
          <input maxLength={200} value={form.vendor_name} onChange={(event) => setValue('vendor_name', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="Shop or supplier" />
        </label>
        <label className="block text-xs font-semibold text-slate-700">Bill amount
          <input required min="0" step="0.01" type="number" value={form.purchase_amount} onChange={(event) => setValue('purchase_amount', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="0.00" />
        </label>
        <label className="block text-xs font-semibold text-slate-700">Purchase date
          <input required type="date" value={form.purchase_date} onChange={(event) => setValue('purchase_date', event.target.value)} className={`${inputClasses} mt-1.5`} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input type="checkbox" checked={form.bill_is_physical} onChange={(event) => setValue('bill_is_physical', event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
        The bill is a physical copy that must be submitted to Back Office
      </label>
      <label className="block text-xs font-semibold text-slate-700">Purchase note (optional)
        <input maxLength={3000} value={form.note} onChange={(event) => setValue('note', event.target.value)} className={`${inputClasses} mt-1.5`} placeholder="Additional purchase details" />
      </label>
      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60">{saving ? 'Saving…' : 'Save purchase and notify requester'}</button>
      </div>
    </form>
  );
}

function RequestCard({
  request,
  isFrontOffice,
  isBackOffice,
  reviewNote,
  setReviewNote,
  acting,
  onReview,
  onPurchase,
  onSubmitBill,
  onConfirmBill,
}) {
  const statusClass = request.status.startsWith('REJECTED')
    ? 'bg-rose-50 text-rose-700'
    : ['PENDING_FRONT_OFFICE', 'PENDING_BACK_OFFICE'].includes(request.status)
      ? 'bg-amber-50 text-amber-700'
      : request.status === 'COMPLETED'
        ? 'bg-emerald-50 text-emerald-700'
        : 'bg-indigo-50 text-indigo-700';

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Receipt className="h-5 w-5" /></span>
          <div className="min-w-0">
            <h3 className="break-words text-base font-bold text-slate-900">{request.item_name}</h3>
            <p className="mt-1 text-sm text-slate-500">Quantity: <span className="font-semibold text-slate-700">{request.quantity}</span></p>
          </div>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusClass}`}>{statusLabels[request.status] || request.status}</span>
      </div>

      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <p className="text-slate-600"><span className="font-semibold text-slate-800">Requested by:</span> {request.requester_name} ({roleLabel(request.requester_role)})</p>
        {request.requested_for_name !== request.requester_name && <p className="text-slate-600"><span className="font-semibold text-slate-800">For:</span> {request.requested_for_name} ({roleLabel(request.requested_for_role)})</p>}
        {request.needed_by && <p className="text-slate-600"><span className="font-semibold text-slate-800">Needed by:</span> {dateLabel(request.needed_by)}</p>}
      </div>
      <div className="mt-3 rounded-xl bg-slate-50 px-4 py-3">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Purpose / details</p>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{request.purpose}</p>
      </div>

      {(request.front_office_note || request.back_office_note) && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {request.front_office_note && <p className="rounded-xl border border-slate-100 px-4 py-3 text-sm text-slate-600"><span className="font-semibold text-slate-800">Front Office note:</span> {request.front_office_note}</p>}
          {request.back_office_note && <p className="rounded-xl border border-slate-100 px-4 py-3 text-sm text-slate-600"><span className="font-semibold text-slate-800">Back Office note:</span> {request.back_office_note}</p>}
        </div>
      )}

      {request.status === 'PURCHASED' || request.status === 'BILL_SUBMITTED' || request.status === 'COMPLETED' ? (
        <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/50 px-4 py-3 text-sm text-slate-700">
          <p className="font-semibold text-slate-900">Purchase details</p>
          <p className="mt-1">{request.purchase_date ? dateLabel(request.purchase_date) : 'Date not recorded'}{request.vendor_name ? ` · ${request.vendor_name}` : ''} · Bill amount {request.purchase_amount}</p>
          <p className="mt-1">{request.bill_is_physical ? request.bill_received_at ? 'Physical bill received by Back Office' : request.bill_submitted_at ? 'Physical bill submitted; Back Office confirmation pending' : 'Physical bill still needs to be submitted to Back Office' : 'Digital / non-physical bill'}</p>
          {request.purchase_note && <p className="mt-1">{request.purchase_note}</p>}
        </div>
      ) : null}

      {(isFrontOffice && request.status === 'PENDING_FRONT_OFFICE') && (
        <div className="mt-4 space-y-3 rounded-2xl border border-amber-100 bg-amber-50/40 p-4">
          <label className="block text-xs font-semibold text-slate-700">Review note (optional)
            <textarea rows={2} maxLength={3000} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} className={`${inputClasses} mt-1.5 resize-y`} placeholder="Add context for Back Office or the requester" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={acting} onClick={() => onReview(request, 'REJECT')} className="rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60">Decline</button>
            <button type="button" disabled={acting} onClick={() => onReview(request, 'FORWARD')} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60">Send to Back Office</button>
          </div>
        </div>
      )}

      {(isBackOffice && request.status === 'PENDING_BACK_OFFICE') && (
        <div className="mt-4 space-y-3 rounded-2xl border border-amber-100 bg-amber-50/40 p-4">
          <label className="block text-xs font-semibold text-slate-700">Approval note (optional)
            <textarea rows={2} maxLength={3000} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} className={`${inputClasses} mt-1.5 resize-y`} placeholder="Add an approval or rejection note" />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={acting} onClick={() => onReview(request, 'REJECT')} className="rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60">Decline</button>
            <button type="button" disabled={acting} onClick={() => onReview(request, 'APPROVE')} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Approve request</button>
          </div>
        </div>
      )}

      {(isFrontOffice && request.status === 'APPROVED') && <PurchasePanel onSubmit={(purchase) => onPurchase(request, purchase)} saving={acting} />}
      {(isFrontOffice && request.status === 'PURCHASED' && request.bill_is_physical && !request.bill_submitted_at) && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
          <p className="text-sm text-slate-600">Hand the physical bill to Back Office, then record the submission.</p>
          <button type="button" disabled={acting} onClick={() => onSubmitBill(request)} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:opacity-60">Mark bill submitted</button>
        </div>
      )}
      {(isBackOffice && request.status === 'BILL_SUBMITTED') && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
          <p className="text-sm text-slate-600">Confirm when the physical bill has arrived at Back Office.</p>
          <button type="button" disabled={acting} onClick={() => onConfirmBill(request)} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Confirm bill received</button>
        </div>
      )}
    </article>
  );
}

function RequestSection({ title, description, requests, emptyText, renderRequest }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {requests.length ? <div className="grid gap-4">{requests.map(renderRequest)}</div> : <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-sm text-slate-500">{emptyText}</div>}
    </section>
  );
}

export default function Stationery() {
  const role = normalizeRole(localStorage.getItem('role'));
  const isFrontOffice = isFrontOfficeRole(role);
  const isBackOffice = isBackOfficeRole(role);
  const isPrincipal = isAdministratorRole(role);
  const isTeacher = role === 'teacher';
  const [requests, setRequests] = useState([]);
  const [people, setPeople] = useState([]);
  const [form, setForm] = useState({ item_name: '', quantity: '1', purpose: '', needed_by: '', requested_for_user_id: '' });
  const [reviewNotes, setReviewNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    APIClient.get('/stationery')
      .then(({ data }) => {
        if (!active) return;
        setRequests(data.requests ?? []);
        setPeople(data.people ?? []);
      })
      .catch((requestError) => { if (active) setError(errorMessage(requestError, 'Stationery requests could not be loaded. Please try again.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  const updateForm = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const submitRequest = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const { data } = await APIClient.post('/stationery', {
        item_name: form.item_name.trim(),
        quantity: Number(form.quantity),
        purpose: form.purpose.trim(),
        needed_by: form.needed_by || null,
        ...(isFrontOffice ? { requested_for_user_id: form.requested_for_user_id || null } : {}),
      });
      setSuccess(data.message || 'The stationery request was submitted.');
      setForm((current) => ({ ...current, item_name: '', quantity: '1', purpose: '', needed_by: '' }));
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(errorMessage(requestError, 'The stationery request could not be submitted. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const performAction = async (request, action, endpoint, payload = {}) => {
    setError('');
    setSuccess('');
    setActingId(request.id);
    try {
      const { data } = await APIClient.post(`/stationery/${request.id}/${endpoint}`, payload);
      setSuccess(data.message || 'The stationery request was updated.');
      setReloadKey((value) => value + 1);
      if (action) setReviewNotes((current) => ({ ...current, [request.id]: '' }));
    } catch (requestError) {
      setError(errorMessage(requestError, 'The stationery request could not be updated. Please try again.'));
    } finally {
      setActingId('');
    }
  };

  const reviewRequest = (request, action) => performAction(
    request,
    action,
    isFrontOffice ? 'front-office-review' : 'back-office-review',
    { action, note: reviewNotes[request.id]?.trim() || null },
  );
  const recordPurchase = (request, purchase) => performAction(request, '', 'purchase', purchase);
  const submitBill = (request) => performAction(request, '', 'submit-bill');
  const confirmBill = (request) => performAction(request, '', 'confirm-bill');

  const renderRequest = (request) => (
    <RequestCard
      key={request.id}
      request={request}
      isFrontOffice={isFrontOffice}
      isBackOffice={isBackOffice}
      reviewNote={reviewNotes[request.id] || ''}
      setReviewNote={(value) => setReviewNotes((current) => ({ ...current, [request.id]: value }))}
      acting={actingId === request.id}
      onReview={reviewRequest}
      onPurchase={recordPurchase}
      onSubmitBill={submitBill}
      onConfirmBill={confirmBill}
    />
  );

  const pendingFrontOffice = requests.filter((request) => request.status === 'PENDING_FRONT_OFFICE');
  const pendingBackOffice = requests.filter((request) => request.status === 'PENDING_BACK_OFFICE');
  const approvedPurchases = requests.filter((request) => request.status === 'APPROVED');
  const purchaseHistory = requests.filter((request) => ['PURCHASED', 'BILL_SUBMITTED', 'COMPLETED'].includes(request.status));
  const backOfficeHistory = requests.filter((request) => ['APPROVED', 'PURCHASED', 'BILL_SUBMITTED', 'COMPLETED'].includes(request.status));
  const declinedRequests = requests.filter((request) => request.status.startsWith('REJECTED'));

  const titleDescription = isFrontOffice
    ? 'Record stationery requests received at the desk, review requests from Teachers and Principal, and route items to Back Office for approval.'
    : isBackOffice
      ? 'Approve stationery purchases and confirm physical bills submitted by Front Office.'
      : 'Request stationery for school use and track Front Office and Back Office decisions.';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><FileText className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Stationary</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-500">{titleDescription}</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">{isFrontOffice ? 'Front Office desk' : isBackOffice ? 'Back Office approval' : isPrincipal ? 'Principal request' : 'Teacher request'}</span>
      </section>

      {error && <Message type="error" text={error} />}
      {success && <Message type="success" text={success} />}

      {(isFrontOffice || isTeacher || isPrincipal) && (
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5 flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">{isFrontOffice ? <Users className="h-5 w-5" /> : <Receipt className="h-5 w-5" />}</span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{isFrontOffice ? 'Add a stationery desk request' : 'Request stationery'}</h2>
              <p className="mt-1 text-sm text-slate-500">{isFrontOffice ? 'Enter an item received at the desk and send it directly to Back Office for approval.' : 'Your request goes to Front Office for review before Back Office approval.'}</p>
            </div>
          </div>
          <form onSubmit={submitRequest} className="grid gap-4 md:grid-cols-2">
            {isFrontOffice && (
              <label className="block text-sm font-semibold text-slate-700">Concerned person
                <select required value={form.requested_for_user_id} onChange={(event) => updateForm('requested_for_user_id', event.target.value)} className={`${inputClasses} mt-2`}>
                  <option value="">Select a Teacher or Principal</option>
                  {people.map((person) => <option key={person.id} value={person.id}>{person.name} ({roleLabel(person.role)})</option>)}
                </select>
              </label>
            )}
            <label className="block text-sm font-semibold text-slate-700">Stationery item
              <input required minLength={2} maxLength={200} value={form.item_name} onChange={(event) => updateForm('item_name', event.target.value)} className={`${inputClasses} mt-2`} placeholder="For example, A4 paper or whiteboard markers" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-semibold text-slate-700">Quantity
                <input required min="1" max="10000" step="1" type="number" value={form.quantity} onChange={(event) => updateForm('quantity', event.target.value)} className={`${inputClasses} mt-2`} />
              </label>
              <label className="block text-sm font-semibold text-slate-700">Needed by (optional)
                <input type="date" value={form.needed_by} onChange={(event) => updateForm('needed_by', event.target.value)} className={`${inputClasses} mt-2`} />
              </label>
            </div>
            <label className="block text-sm font-semibold text-slate-700 md:col-span-2">Purpose / details
              <textarea required minLength={5} maxLength={3000} rows={3} value={form.purpose} onChange={(event) => updateForm('purpose', event.target.value)} className={`${inputClasses} mt-2 resize-y`} placeholder="Explain what the item is needed for" />
            </label>
            <div className="flex justify-end md:col-span-2">
              <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Submitting…' : isFrontOffice ? 'Send to Back Office' : 'Submit request'}</button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <div role="status" className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center text-sm text-slate-500">Loading stationery requests…</div>
      ) : (
        <div className="space-y-7">
          {isFrontOffice && <RequestSection title="Requests awaiting Front Office review" description="Requests submitted by Teachers and Principal." requests={pendingFrontOffice} emptyText="No requests are waiting for Front Office review." renderRequest={renderRequest} />}
          {isFrontOffice && <RequestSection title="Requests awaiting Back Office approval" requests={pendingBackOffice} emptyText="No requests are waiting for Back Office approval." renderRequest={renderRequest} />}
          {isBackOffice && <RequestSection title="Requests awaiting approval" description="Approve or decline requests sent by Front Office." requests={pendingBackOffice} emptyText="No stationery requests are waiting for approval." renderRequest={renderRequest} />}
          {(isFrontOffice || isBackOffice) && <RequestSection title={isFrontOffice ? 'Approved requests to purchase' : 'Approved requests and bill records'} requests={isFrontOffice ? approvedPurchases : backOfficeHistory} emptyText={isFrontOffice ? 'No approved requests are waiting to be purchased.' : 'No approved purchase or bill records yet.'} renderRequest={renderRequest} />}
          {isFrontOffice && <RequestSection title="Purchase and bill follow-up" requests={purchaseHistory} emptyText="No stationery purchases have been recorded." renderRequest={renderRequest} />}
          {isFrontOffice && <RequestSection title="Declined requests" requests={declinedRequests} emptyText="No stationery requests have been declined." renderRequest={renderRequest} />}
          {(isTeacher || isPrincipal) && <RequestSection title="My stationery requests" requests={requests} emptyText="You have not submitted any stationery requests." renderRequest={renderRequest} />}
        </div>
      )}
    </div>
  );
}
