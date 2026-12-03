import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { FaWhatsapp } from 'react-icons/fa';
import API_BASE_URL from '../apiConfig';
import {
  normalizePhoneDigits,
  extractTemplateDetails,
  getTemplateFieldLabels,
  renderTemplatePreview,
  getStatusBadgeStyle,
  getNextServiceInfo,
  buildCustomerPresets,
} from '../utils/whatsappUtils';

const WhatsAppCustomerPage = () => {
  const { customerId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [customer, setCustomer] = useState(location.state?.customer || null);
  const [loadingCustomer, setLoadingCustomer] = useState(!location.state?.customer);

  const [mode, setMode] = useState('template'); // 'template' | 'text'
  const [phoneInfo, setPhoneInfo] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState('');
  const [headerParams, setHeaderParams] = useState([]);
  const [bodyParams, setBodyParams] = useState([]);
  const [customText, setCustomText] = useState('');
  const [logs, setLogs] = useState([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Fetch customer if navigated directly or refreshed without router state
  useEffect(() => {
    if (location.state?.customer && location.state.customer._id === customerId) {
      setCustomer(location.state.customer);
      setLoadingCustomer(false);
      return;
    }

    const fetchCustomerById = async () => {
      setLoadingCustomer(true);
      try {
        const res = await fetch(`${API_BASE_URL}/customers`);
        const json = await res.json();
        if (json.success) {
          const found = (json.data || []).find((c) => c._id === customerId) || null;
          setCustomer(found);
        }
      } catch (err) {
        setFeedback({ type: 'error', text: `Failed to load customer: ${err.message}` });
      } finally {
        setLoadingCustomer(false);
      }
    };

    fetchCustomerById();
  }, [customerId, location.state]);

  const normalizedPhone = normalizePhoneDigits(customer?.mobileNumber);
  const presets = useMemo(() => buildCustomerPresets(customer), [customer]);
  const nextService = useMemo(() => getNextServiceInfo(customer), [customer]);

  const approvedTemplates = useMemo(
    () => templates.filter((t) => t.status === 'APPROVED'),
    [templates]
  );

  const selectedTemplate = useMemo(
    () =>
      approvedTemplates.find(
        (t) => `${t.name}::${t.language}` === selectedTemplateKey
      ) || null,
    [approvedTemplates, selectedTemplateKey]
  );

  const templateDetails = useMemo(
    () => extractTemplateDetails(selectedTemplate),
    [selectedTemplate]
  );

  const templateFieldLabels = useMemo(
    () => getTemplateFieldLabels(selectedTemplate),
    [selectedTemplate]
  );

  const previewText = useMemo(() => {
    if (mode === 'text') return customText;
    return renderTemplatePreview(selectedTemplate, headerParams, bodyParams);
  }, [mode, customText, selectedTemplate, headerParams, bodyParams]);

  const loadWhatsAppContext = async () => {
    if (!customer) return;
    setLoadingInit(true);
    setFeedback(null);
    try {
      const [statusRes, tplRes, logsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/whatsapp/status`),
        fetch(`${API_BASE_URL}/whatsapp/templates`),
        fetch(
          `${API_BASE_URL}/whatsapp/logs?phoneNumber=${encodeURIComponent(
            customer.mobileNumber || ''
          )}&limit=25`
        ),
      ]);

      const [statusJson, tplJson, logsJson] = await Promise.all([
        statusRes.json(),
        tplRes.json(),
        logsRes.json(),
      ]);

      if (statusJson.success) {
        setPhoneInfo(statusJson.data);
      }
      if (tplJson.success) {
        const list = tplJson.data || [];
        setTemplates(list);
        const approved = list.filter((t) => t.status === 'APPROVED');
        const preferredName = nextService.serviceLabel
          ? 'service_schedule_reminder'
          : 'customer_welcome_registration';
        const defaultTpl =
          approved.find((t) => t.name === preferredName) || approved[0];
        if (defaultTpl) {
          setSelectedTemplateKey(`${defaultTpl.name}::${defaultTpl.language}`);
        }
      }
      if (logsJson.success) {
        setLogs(logsJson.data || []);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Failed to connect to WhatsApp API: ${err.message}`,
      });
    } finally {
      setLoadingInit(false);
    }
  };

  useEffect(() => {
    if (customer) {
      setCustomText(presets[0]?.text || '');
      loadWhatsAppContext();
    }
  }, [customer?._id]);

  useEffect(() => {
    if (!selectedTemplate) {
      setHeaderParams([]);
      setBodyParams([]);
      return;
    }
    const { headerPlaceholders, bodyPlaceholders } = extractTemplateDetails(selectedTemplate);
    setHeaderParams(headerPlaceholders.map(() => ''));
    setBodyParams(
      bodyPlaceholders.map((num, idx) => {
        if (idx === 0) return customer?.userName || '';
        if (idx === 1) return customer?.productNameAndModel || '';
        if (idx === 2) return customer?.cardNumber || '';
        if (idx === 3) return nextService.serviceLabel || '';
        if (idx === 4) return nextService.serviceDateFormatted || '';
        return '';
      })
    );
  }, [selectedTemplateKey, customer?._id, nextService.serviceLabel, nextService.serviceDateFormatted]);

  const handleSend = async (e) => {
    e.preventDefault();
    setFeedback(null);

    if (!normalizedPhone) {
      setFeedback({ type: 'error', text: 'Customer does not have a valid mobile number.' });
      return;
    }

    if (mode === 'template' && !selectedTemplate) {
      setFeedback({ type: 'error', text: 'Please select an approved WhatsApp template.' });
      return;
    }

    if (mode === 'text' && !customText.trim()) {
      setFeedback({ type: 'error', text: 'Please enter a message to send.' });
      return;
    }

    setSending(true);
    try {
      const payload =
        mode === 'template'
          ? {
              customerId: customer._id,
              customerName: customer.userName,
              phoneNumber: normalizedPhone,
              messageType: 'template',
              templateName: selectedTemplate.name,
              languageCode: selectedTemplate.language,
              headerParams: headerParams.slice(0, templateDetails.headerPlaceholders.length),
              bodyParams: bodyParams.slice(0, templateDetails.bodyPlaceholders.length),
              bodyPreview: previewText,
            }
          : {
              customerId: customer._id,
              customerName: customer.userName,
              phoneNumber: normalizedPhone,
              messageType: 'text',
              text: customText.trim(),
            };

      const res = await fetch(`${API_BASE_URL}/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.success) {
        setFeedback({
          type: 'success',
          text: `Message sent to +${normalizedPhone} via WhatsApp Cloud API!`,
        });
        if (data.log) {
          setLogs((prev) => [data.log, ...prev]);
        }
      } else {
        setFeedback({
          type: 'error',
          text: data.error || 'Failed to send message via WhatsApp API.',
        });
        if (data.log) {
          setLogs((prev) => [data.log, ...prev]);
        }
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Network error: ${err.message}`,
      });
    } finally {
      setSending(false);
    }
  };

  if (loadingCustomer) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <div className="h-12 w-12 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin"></div>
        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest animate-pulse">
          Loading Customer Record...
        </p>
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="bg-white rounded-md border border-gray-100 shadow-sm p-10 text-center space-y-4">
        <p className="text-sm font-bold text-gray-600">Customer record not found.</p>
        <button
          type="button"
          onClick={() => navigate('/database')}
          className="cursor-pointer px-4 py-2 bg-[#D15616] text-white rounded-md text-xs font-black uppercase tracking-widest"
        >
          Back to Customer Database
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 font-['Plus_Jakarta_Sans']">
      {/* Top Customer Header Card */}
      <div className="bg-white rounded-md border border-gray-100 shadow-sm p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => navigate('/database')}
            className="cursor-pointer px-3 py-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-md text-[10px] font-black uppercase tracking-widest text-gray-600 transition-colors"
          >
            ← Back
          </button>
          <div className="h-12 w-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/20 shrink-0">
            <FaWhatsapp size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-xl font-black text-gray-900 tracking-tight">
                {customer.userName}
              </h3>
              <span className="px-2.5 py-0.5 text-[10px] font-black rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                +{normalizedPhone || 'N/A'}
              </span>
              {customer.cardNumber && (
                <span className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-gray-100 text-gray-600">
                  Card: {customer.cardNumber}
                </span>
              )}
            </div>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-1">
              {customer.productNameAndModel || 'RO Water Purifier'}
              {nextService.serviceLabel && (
                <span className="text-[#D15616] ml-2">
                  • {nextService.serviceLabel} ({nextService.serviceDateFormatted})
                </span>
              )}
              {phoneInfo?.display_phone_number && (
                <span className="text-emerald-600 ml-2">
                  • From {phoneInfo.display_phone_number}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => navigate('/whatsapp')}
            className="cursor-pointer px-3.5 py-2 bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-md text-[10px] font-black uppercase tracking-widest text-gray-600"
          >
            WhatsApp Hub
          </button>
          <button
            type="button"
            onClick={() => window.open(`https://wa.me/${normalizedPhone}`, '_blank')}
            className="cursor-pointer px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md text-[10px] font-black uppercase tracking-widest text-emerald-700"
          >
            Open in WhatsApp App ↗
          </button>
        </div>
      </div>

      {loadingInit ? (
        <div className="bg-white rounded-md border border-gray-100 shadow-sm py-16 flex items-center justify-center gap-3 text-xs font-bold text-gray-400 uppercase tracking-widest">
          <div className="h-6 w-6 border-2 border-emerald-200 border-t-emerald-600 rounded-full animate-spin"></div>
          Syncing WhatsApp Business API...
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
          {/* Left: Composer Form */}
          <form
            onSubmit={handleSend}
            className="xl:col-span-3 bg-white rounded-md border border-gray-100 shadow-sm p-6 space-y-5 h-fit"
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMode('template')}
                  className={`cursor-pointer px-3.5 py-2 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${
                    mode === 'template'
                      ? 'bg-white text-emerald-600 shadow-sm'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Approved Template
                </button>
                <button
                  type="button"
                  onClick={() => setMode('text')}
                  className={`cursor-pointer px-3.5 py-2 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${
                    mode === 'text'
                      ? 'bg-white text-emerald-600 shadow-sm'
                      : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  Custom Text (24h Window)
                </button>
              </div>
            </div>

            {mode === 'template' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                    Select Approved Template ({approvedTemplates.length})
                  </label>
                  {approvedTemplates.length === 0 ? (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs font-semibold text-amber-700">
                      No approved templates found in this WhatsApp Business Account.
                    </div>
                  ) : (
                    <select
                      value={selectedTemplateKey}
                      onChange={(e) => setSelectedTemplateKey(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500"
                    >
                      {approvedTemplates.map((tpl) => (
                        <option
                          key={`${tpl.name}::${tpl.language}`}
                          value={`${tpl.name}::${tpl.language}`}
                        >
                          {tpl.name} ({tpl.language} • {tpl.category})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {(templateDetails.headerPlaceholders.length > 0 ||
                  templateDetails.bodyPlaceholders.length > 0) && (
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3.5">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      Message Details
                    </p>

                    {templateDetails.headerPlaceholders.map((num, idx) => {
                      const fieldLabel = templateFieldLabels.headerLabels[idx] || `Header ${num}`;
                      return (
                        <div key={`h-${num}`} className="flex flex-col gap-1">
                          <label className="text-[10px] font-bold text-gray-500">
                            {fieldLabel}
                          </label>
                          <input
                            type="text"
                            value={headerParams[idx] || ''}
                            onChange={(e) => {
                              const next = [...headerParams];
                              next[idx] = e.target.value;
                              setHeaderParams(next);
                            }}
                            placeholder={`Enter ${fieldLabel.toLowerCase()}`}
                            className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-800 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      );
                    })}

                    {templateDetails.bodyPlaceholders.map((num, idx) => {
                      const fieldLabel = templateFieldLabels.bodyLabels[idx] || `Field ${num}`;
                      return (
                        <div key={`b-${num}`} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <label className="text-[10px] font-bold text-gray-500">
                              {fieldLabel}
                            </label>
                            <div className="flex gap-1.5 flex-wrap">
                              {[
                                { label: 'Name', val: customer.userName },
                                { label: 'Product', val: customer.productNameAndModel },
                                { label: 'Card No', val: customer.cardNumber },
                                { label: 'Next Service', val: nextService.serviceLabel },
                                { label: 'Due Date', val: nextService.serviceDateFormatted },
                                { label: 'Mobile', val: customer.mobileNumber },
                              ]
                                .filter((c) => c.val)
                                .map((chip) => (
                                  <button
                                    key={chip.label}
                                    type="button"
                                    onClick={() => {
                                      const next = [...bodyParams];
                                      next[idx] = chip.val;
                                      setBodyParams(next);
                                    }}
                                    className="cursor-pointer px-2 py-0.5 text-[9px] font-black uppercase bg-emerald-50 text-emerald-700 rounded border border-emerald-200 hover:bg-emerald-100"
                                  >
                                    + {chip.label}
                                  </button>
                                ))}
                            </div>
                          </div>
                          <input
                            type="text"
                            required
                            value={bodyParams[idx] || ''}
                            onChange={(e) => {
                              const next = [...bodyParams];
                              next[idx] = e.target.value;
                              setBodyParams(next);
                            }}
                            placeholder={`Enter ${fieldLabel.toLowerCase()}`}
                            className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-800 focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                    Quick Presets:
                  </span>
                  {presets.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setCustomText(p.text)}
                      className="cursor-pointer px-2.5 py-1 text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={5}
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  placeholder="Type your WhatsApp message..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-semibold text-gray-800 focus:outline-none focus:border-emerald-500"
                />
                <p className="text-[10px] text-amber-600 font-semibold">
                  Note: Meta allows free-form custom text only within 24 hours of a customer&apos;s incoming reply. Use an Approved Template to start a new conversation.
                </p>
              </div>
            )}

            {feedback && (
              <div
                className={`p-3.5 rounded-lg text-xs font-bold border ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-600 border-red-200'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => navigate('/database')}
                className="cursor-pointer px-4 py-2.5 text-xs font-bold text-gray-500 hover:text-gray-700 uppercase tracking-widest"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || (mode === 'template' && !selectedTemplate)}
                className="cursor-pointer px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black uppercase tracking-widest rounded-lg shadow-lg shadow-emerald-600/20 flex items-center gap-2 transition-all"
              >
                <FaWhatsapp size={15} />
                {sending ? 'Sending...' : 'Send via WhatsApp API'}
              </button>
            </div>
          </form>

          {/* Right: Live Preview + Message History */}
          <div className="xl:col-span-2 space-y-6">
            {previewText && (
              <div className="bg-white rounded-md border border-gray-100 shadow-sm p-5">
                <p className="text-[10px] font-black text-emerald-700 uppercase tracking-widest mb-2.5">
                  Message Preview
                </p>
                <div className="p-4 bg-emerald-50/60 border border-emerald-100 rounded-xl">
                  <p className="text-xs text-gray-800 whitespace-pre-line leading-relaxed font-medium">
                    {previewText}
                  </p>
                </div>
              </div>
            )}

            <div className="bg-white rounded-md border border-gray-100 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                  Recent WhatsApp History ({logs.length})
                </p>
                <button
                  type="button"
                  onClick={loadWhatsAppContext}
                  className="cursor-pointer text-[10px] font-black uppercase tracking-wider text-emerald-600 hover:underline"
                >
                  Refresh
                </button>
              </div>
              {logs.length === 0 ? (
                <p className="text-xs text-gray-400 italic">
                  No WhatsApp API messages logged for this number yet.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {logs.map((item) => (
                    <div
                      key={item._id}
                      className={`p-3 rounded-lg flex flex-col gap-1 border ${
                        item.direction === 'inbound'
                          ? 'bg-indigo-50/70 border-indigo-200'
                          : 'bg-gray-50 border-gray-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[9px] font-black uppercase tracking-wider ${
                              item.direction === 'inbound' ? 'text-indigo-700' : 'text-gray-500'
                            }`}
                          >
                            {item.direction === 'inbound' ? '← Customer Reply' : '→ Outbound'}
                            {item.templateName ? ` • ${item.templateName}` : ''}
                          </span>
                          <span
                            className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-full border ${getStatusBadgeStyle(
                              item.status
                            )}`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <span className="text-[10px] text-gray-400 font-semibold">
                          {new Date(item.createdAt).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-xs text-gray-800 whitespace-pre-line">{item.body}</p>
                      {item.errorMessage && (
                        <p className="text-[10px] text-red-500 font-semibold">
                          Error: {item.errorMessage}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WhatsAppCustomerPage;
