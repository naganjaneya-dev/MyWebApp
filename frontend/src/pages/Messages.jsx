import { useEffect, useMemo, useState } from 'react';
import APIClient from '../api/client';
import { AlertCircle, CheckCircle2, Clock, MessageCircle, Send, Users } from '../components/Icons';

const inputClasses = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/10';

function requestErrorMessage(error, fallback) {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).filter(Boolean).join(' ') || fallback;
  return typeof detail === 'string' && detail ? detail : fallback;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function StatusMessage({ type, children }) {
  const isError = type === 'error';
  const Icon = isError ? AlertCircle : CheckCircle2;
  return (
    <div role={isError ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${isError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

function campaignStatus(status) {
  if (status === 'SENT') return { label: 'Accepted', style: 'bg-emerald-50 text-emerald-700' };
  if (status === 'PARTIAL') return { label: 'Partially accepted', style: 'bg-amber-50 text-amber-700' };
  if (status === 'FAILED') return { label: 'Failed', style: 'bg-rose-50 text-rose-700' };
  return { label: 'Sending', style: 'bg-indigo-50 text-indigo-700' };
}

export default function Messages() {
  const [options, setOptions] = useState({ channels: {}, grades: [] });
  const [campaigns, setCampaigns] = useState([]);
  const [channel, setChannel] = useState('SMS');
  const [grade, setGrade] = useState('');
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [campaignError, setCampaignError] = useState('');
  const [campaignDetails, setCampaignDetails] = useState({});
  const [expandedCampaign, setExpandedCampaign] = useState('');
  const [detailLoadingId, setDetailLoadingId] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const currentChannel = options.channels[channel];
  const isConfigured = Boolean(currentChannel?.configured);
  const targetLabel = useMemo(() => grade || 'All current grades', [grade]);
  const audienceTooLarge = (preview?.recipient_count ?? 0) > (options.max_recipients ?? 500);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([APIClient.get('/messages/options'), APIClient.get('/messages')])
      .then(([optionsResponse, campaignsResponse]) => {
        if (!active) return;
        setOptions(optionsResponse.data);
        setCampaigns(campaignsResponse.data ?? []);
        setCampaignError('');
      })
      .catch((requestError) => {
        if (active) setCampaignError(requestErrorMessage(requestError, 'Messaging information could not be loaded.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    setPreviewLoading(true);
    APIClient.get('/messages/preview', { params: grade ? { grade } : {} })
      .then(({ data }) => { if (active) setPreview(data); })
      .catch((requestError) => {
        if (active) setError(requestErrorMessage(requestError, 'Guardian contacts could not be previewed.'));
      })
      .finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; };
  }, [grade]);

  useEffect(() => {
    if (!campaigns.some((campaign) => campaign.status === 'PROCESSING')) return undefined;
    const timer = window.setInterval(() => {
      APIClient.get('/messages')
        .then(({ data }) => {
          setCampaigns(data ?? []);
          if (expandedCampaign) {
            APIClient.get(`/messages/${expandedCampaign}`)
              .then(({ data: detail }) => setCampaignDetails((current) => ({ ...current, [expandedCampaign]: detail })))
              .catch(() => {});
          }
        })
        .catch((requestError) => setCampaignError(requestErrorMessage(requestError, 'Campaign progress could not be refreshed.')));
    }, 3500);
    return () => window.clearInterval(timer);
  }, [campaigns, expandedCampaign]);

  const send = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!preview?.recipient_count || !isConfigured) return;
    const confirmed = window.confirm(`Send this ${channel === 'SMS' ? 'SMS' : 'WhatsApp message'} to ${preview.recipient_count} guardian phone number(s) in ${targetLabel}?`);
    if (!confirmed) return;

    setSending(true);
    try {
      const { data } = await APIClient.post('/messages', {
        channel,
        grade: grade || null,
        body: body.trim(),
        confirm_recipient_count: preview.recipient_count,
      });
      const skipped = data.invalid_count ? ` ${data.invalid_count} invalid phone number(s) were skipped.` : '';
      setSuccess(`${data.message}${skipped}`);
      setBody('');
      setReloadKey((value) => value + 1);
    } catch (requestError) {
      setError(requestErrorMessage(requestError, 'The message could not be started. Refresh the audience preview and try again.'));
    } finally {
      setSending(false);
    }
  };

  const toggleCampaign = async (campaignId) => {
    if (expandedCampaign === campaignId) {
      setExpandedCampaign('');
      return;
    }
    setExpandedCampaign(campaignId);
    if (campaignDetails[campaignId]) return;
    setDetailLoadingId(campaignId);
    try {
      const { data } = await APIClient.get(`/messages/${campaignId}`);
      setCampaignDetails((current) => ({ ...current, [campaignId]: data }));
    } catch (requestError) {
      setCampaignError(requestErrorMessage(requestError, 'Recipient results could not be loaded.'));
    } finally {
      setDetailLoadingId('');
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><MessageCircle className="h-6 w-6" /></span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">SMS &amp; WhatsApp</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-500">Send school updates to family contacts who are set to receive notifications. Review the audience before sending.</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">Family messaging</span>
      </section>

      {error && <StatusMessage type="error">{error}</StatusMessage>}
      {success && <StatusMessage type="success">{success}</StatusMessage>}
      {campaignError && <StatusMessage type="error">{campaignError}</StatusMessage>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-6">
            <h2 className="text-lg font-bold text-slate-900">Compose a message</h2>
            <p className="mt-1 text-sm text-slate-500">Messages are submitted in the background and recorded per recipient.</p>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
            {['SMS', 'WHATSAPP'].map((item) => (
              <button key={item} type="button" onClick={() => { setChannel(item); setError(''); }} className={`rounded-xl px-4 py-3 text-sm font-bold transition ${channel === item ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                {item === 'SMS' ? 'SMS' : 'WhatsApp'}
              </button>
            ))}
          </div>

          {!isConfigured && !loading && (
            <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-bold">{channel === 'SMS' ? 'SMS' : 'WhatsApp'} sending is not configured</p>
              <p className="mt-1">Set <code className="rounded bg-amber-100 px-1">TWILIO_ACCOUNT_SID</code>, <code className="rounded bg-amber-100 px-1">TWILIO_AUTH_TOKEN</code>, and the channel sender on the API server, then restart it.</p>
              <p className="mt-1 text-xs">Sender setting: <code>{channel === 'SMS' ? 'TWILIO_SMS_FROM' : 'TWILIO_WHATSAPP_FROM'}</code></p>
            </div>
          )}

          <form className="space-y-5" onSubmit={send}>
            <div>
              <label htmlFor="message-grade" className="mb-2 block text-sm font-semibold text-slate-700">Audience</label>
              <select id="message-grade" value={grade} onChange={(event) => setGrade(event.target.value)} className={inputClasses}>
                <option value="">All current grades</option>
                {(options.grades ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <label htmlFor="message-body" className="text-sm font-semibold text-slate-700">Message</label>
                <span className="text-xs text-slate-400">{body.length}/1600</span>
              </div>
              <textarea id="message-body" value={body} onChange={(event) => setBody(event.target.value)} rows={6} maxLength={1600} required placeholder="Write a clear update for families…" className={inputClasses} />
              <p className="mt-2 text-xs text-slate-500">SMS length affects how the carrier splits and bills the message.</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2 text-sm text-slate-700"><Users className="h-4 w-4 text-indigo-500" /><span>Audience size</span></div>
              <div className="text-right">
                <strong className="text-lg text-slate-900">{previewLoading ? '…' : preview?.recipient_count ?? 0}</strong>
                <span className="ml-2 text-xs text-slate-500">unique phone number(s)</span>
              </div>
              {Boolean(preview?.invalid_count) && <p className="basis-full text-xs text-amber-800">{preview.invalid_count} contact number(s) are invalid and will be skipped.</p>}
              {audienceTooLarge && <p className="basis-full text-xs text-rose-700">This audience exceeds the {options.max_recipients ?? 500} number limit. Choose a grade to send smaller campaigns.</p>}
            </div>

            <button type="submit" disabled={sending || loading || previewLoading || audienceTooLarge || !isConfigured || !preview?.recipient_count || !body.trim()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
              <Send className="h-4 w-4" />{sending ? 'Starting…' : `Send ${channel === 'SMS' ? 'SMS' : 'WhatsApp'}`}
            </button>
          </form>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Recipient preview</h2>
              <p className="mt-1 text-sm text-slate-500">{targetLabel} · opted-in family contacts</p>
            </div>
            <Users className="mt-1 h-5 w-5 text-slate-400" />
          </div>
          {previewLoading ? <p className="py-8 text-center text-sm text-slate-500">Loading guardian contacts…</p> : preview?.sample?.length ? (
            <div className="divide-y divide-slate-100">
              {preview.sample.map((recipient, index) => (
                <div key={`${recipient.masked_phone}-${index}`} className="flex items-center justify-between gap-3 py-3 first:pt-1">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{recipient.recipient_name}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{recipient.student_name} · {recipient.grade}</p>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-slate-500">{recipient.masked_phone}</span>
                </div>
              ))}
              {preview.recipient_count > preview.sample.length && <p className="pt-3 text-xs text-slate-400">Plus {preview.recipient_count - preview.sample.length} more unique number(s).</p>}
            </div>
          ) : <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500">No eligible guardian phone numbers were found for this audience.</p>}
          <p className="mt-5 rounded-xl bg-indigo-50 px-4 py-3 text-xs leading-5 text-indigo-800">Each unique number receives one copy. Numbers are taken from guardian profiles with notifications enabled.</p>
        </section>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Recent campaigns</h2>
            <p className="mt-1 text-sm text-slate-500">Accepted means the provider accepted the message; it does not confirm final carrier delivery.</p>
          </div>
          <button type="button" onClick={() => setReloadKey((value) => value + 1)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"><Clock className="h-3.5 w-3.5" />Refresh</button>
        </div>
        {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading campaigns…</p> : campaigns.length ? (
          <div className="space-y-3">
            {campaigns.map((campaign) => {
              const status = campaignStatus(campaign.status);
              return (
                <article key={campaign.id} className="rounded-2xl border border-slate-100 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">{campaign.channel === 'WHATSAPP' ? 'WhatsApp' : 'SMS'}</span>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${status.style}`}>{status.label}</span>
                        <span className="text-xs text-slate-400">{formatDate(campaign.created_at)}</span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{campaign.body_preview}</p>
                    </div>
                    <div className="shrink-0 text-right text-xs text-slate-500">
                      <p className="font-semibold text-slate-700">{campaign.accepted_count}/{campaign.recipient_count} accepted</p>
                      {campaign.failed_count > 0 && <p className="mt-1 text-rose-600">{campaign.failed_count} failed</p>}
                      {campaign.invalid_count > 0 && <p className="mt-1 text-amber-700">{campaign.invalid_count} skipped</p>}
                      <p className="mt-1">{campaign.grade || 'All current grades'}</p>
                      <button type="button" aria-expanded={expandedCampaign === campaign.id} onClick={() => toggleCampaign(campaign.id)} className="mt-2 font-semibold text-indigo-600 hover:text-indigo-800">
                        {detailLoadingId === campaign.id ? 'Loading…' : expandedCampaign === campaign.id ? 'Hide recipients' : 'View recipients'}
                      </button>
                    </div>
                  </div>
                  {expandedCampaign === campaign.id && (
                    <div className="mt-4 max-h-80 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
                      {(campaignDetails[campaign.id]?.recipients ?? []).map((recipient, index) => (
                        <div key={`${recipient.masked_phone}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-700">{recipient.recipient_name} · {recipient.student_name}</p>
                            <p className="mt-0.5 text-slate-400">{recipient.grade} · {recipient.masked_phone}</p>
                            {recipient.error_message && <p className="mt-1 text-rose-600">{recipient.error_message}</p>}
                          </div>
                          <span className={`rounded-full px-2 py-1 font-bold ${recipient.status === 'SENT' ? 'bg-emerald-50 text-emerald-700' : recipient.status === 'FAILED' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{recipient.status === 'SENT' ? 'Accepted' : recipient.status === 'FAILED' ? 'Failed' : 'Queued'}</span>
                        </div>
                      ))}
                      {campaignDetails[campaign.id] && !campaignDetails[campaign.id].recipients.length && <p className="py-4 text-xs text-slate-500">No recipient rows are available.</p>}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500">No messages have been sent yet.</p>}
      </section>
    </div>
  );
}
