import React, { useState, useEffect, useMemo } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import API_BASE_URL from '../apiConfig';
import {
  normalizePhoneDigits,
  extractTemplateDetails,
  getTemplateFieldLabels,
  renderTemplatePreview,
  getStatusBadgeStyle,
  getNextServiceInfo,
} from '../utils/whatsappUtils';

const calculateDates = (baseDateStr) => {
  if (!baseDateStr) return [];
  const baseDate = new Date(baseDateStr);
  return [4, 8, 12].map((months) => {
    const d = new Date(baseDate);
    d.setMonth(d.getMonth() + months);
    return d;
  });
};

const addOneYear = (dateVal) => {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  d.setFullYear(d.getFullYear() + 1);
  return d;
};

const WhatsAppCenter = () => {
  const [activeSubTab, setActiveSubTab] = useState('bulk'); // 'inbox' | 'bulk' | 'templates' | 'logs'
  const [phoneInfo, setPhoneInfo] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Inbox / Replies State
  const [inboxFilter, setInboxFilter] = useState('replies'); // 'replies' | 'all'
  const [selectedChatPhone, setSelectedChatPhone] = useState('');
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState(null);

  // Bulk Campaign State
  const [segment, setSegment] = useState('currentMonth');
  const [searchFilter, setSearchFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [selectedTemplateKey, setSelectedTemplateKey] = useState('');
  // Variable mapping per placeholder: 'customerName' | 'productName' | 'mobileNumber' | 'custom'
  const [bodyMappings, setBodyMappings] = useState([]);
  const [customBodyValues, setCustomBodyValues] = useState([]);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);

  const loadAll = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [statusRes, tplRes, custRes, logsRes] = await Promise.all([
        fetch(`${API_BASE_URL}/whatsapp/status`),
        fetch(`${API_BASE_URL}/whatsapp/templates`),
        fetch(`${API_BASE_URL}/customers`),
        fetch(`${API_BASE_URL}/whatsapp/logs?limit=150`),
      ]);

      const [statusJson, tplJson, custJson, logsJson] = await Promise.all([
        statusRes.json(),
        tplRes.json(),
        custRes.json(),
        logsRes.json(),
      ]);

      if (statusJson.success) setPhoneInfo(statusJson.data);
      else setErrorMsg(statusJson.error || 'Failed to verify WhatsApp connection');

      if (tplJson.success) {
        const list = tplJson.data || [];
        setTemplates(list);
        const approved = list.filter((t) => t.status === 'APPROVED');
        const defaultTpl =
          approved.find((t) => t.name === 'service_schedule_reminder') || approved[0];
        if (defaultTpl) {
          setSelectedTemplateKey(`${defaultTpl.name}::${defaultTpl.language}`);
        }
      }
      if (custJson.success) setCustomers(custJson.data || []);
      if (logsJson.success) setLogs(logsJson.data || []);
    } catch (err) {
      setErrorMsg(`Connection error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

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

  useEffect(() => {
    const count = templateDetails.bodyPlaceholders.length;
    setBodyMappings(
      Array.from({ length: count }, (_, idx) => {
        if (idx === 0) return 'customerName';
        if (idx === 1) return 'productName';
        if (idx === 2) return 'cardNumber';
        if (idx === 3) return 'nextServiceLabel';
        if (idx === 4) return 'nextServiceDate';
        return 'custom';
      })
    );
    setCustomBodyValues(Array.from({ length: count }, () => ''));
  }, [selectedTemplateKey, templateDetails.bodyPlaceholders.length]);

  const segmentedCustomers = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const nextMonthDate = new Date(currentYear, currentMonth + 1, 1);
    const nextYear = nextMonthDate.getFullYear();
    const nextMonth = nextMonthDate.getMonth();
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

    let list = customers.filter((c) => normalizePhoneDigits(c.mobileNumber).length >= 10);

    if (segment === 'dueToday' || segment === 'dueNext7Days') {
      const startOfToday = new Date(currentYear, currentMonth, now.getDate());
      const endWindow = new Date(startOfToday);
      if (segment === 'dueToday') {
        endWindow.setHours(23, 59, 59, 999);
      } else {
        endWindow.setDate(endWindow.getDate() + 7);
        endWindow.setHours(23, 59, 59, 999);
      }
      list = list.filter((cust) => {
        const { serviceDateObj } = getNextServiceInfo(cust);
        return (
          serviceDateObj &&
          serviceDateObj >= startOfToday &&
          serviceDateObj <= endWindow
        );
      });
    } else if (segment === 'currentMonth' || segment === 'nextMonth') {
      const targetYear = segment === 'currentMonth' ? currentYear : nextYear;
      const targetMonth = segment === 'currentMonth' ? currentMonth : nextMonth;
      list = list.filter((cust) => {
        if (cust.customerType === 'Outside Customer' && !cust.isACMC) return false;
        const services = cust.isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
        const nextIdx = services?.findIndex((s) => !s);
        if (nextIdx === undefined || nextIdx === -1) return false;
        const base = cust.isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
        const due = calculateDates(base)[nextIdx];
        return due && due.getFullYear() === targetYear && due.getMonth() === targetMonth;
      });
    } else if (segment === 'expiringThisMonth') {
      list = list.filter((cust) => {
        const exp = cust.isACMC
          ? cust.acmcExpiryDate
            ? new Date(cust.acmcExpiryDate)
            : addOneYear(cust.acmcStartDate)
          : cust.customerType !== 'Outside Customer'
          ? addOneYear(cust.dateOfInstallationOrService)
          : null;
        return exp && !isNaN(exp.getTime()) && exp.getFullYear() === currentYear && exp.getMonth() === currentMonth;
      });
    } else if (segment === 'expired') {
      list = list.filter((c) => {
        if (c.isACMC || c.customerType === 'Outside Customer' || !c.dateOfInstallationOrService) return false;
        const isCompleted = c.servicesCompleted?.length === 3 && c.servicesCompleted.every(Boolean);
        return isCompleted || new Date(c.dateOfInstallationOrService) <= oneYearAgo;
      });
    } else if (segment === 'acmc_expired') {
      list = list.filter((c) => {
        if (!c.isACMC) return false;
        const isCompleted = c.acmcServicesCompleted?.length === 3 && c.acmcServicesCompleted.every(Boolean);
        const isExpired = c.acmcExpiryDate && new Date(c.acmcExpiryDate) < now;
        return isCompleted || isExpired;
      });
    }

    // Deduplicate by normalized mobile number
    const dedup = new Map();
    list.forEach((c) => {
      const key = normalizePhoneDigits(c.mobileNumber);
      if (!dedup.has(key)) dedup.set(key, c);
    });
    let result = Array.from(dedup.values());

    if (searchFilter.trim()) {
      const q = searchFilter.toLowerCase();
      result = result.filter(
        (c) =>
          c.userName?.toLowerCase().includes(q) ||
          c.mobileNumber?.includes(q) ||
          c.productNameAndModel?.toLowerCase().includes(q)
      );
    }

    return result;
  }, [customers, segment, searchFilter]);

  useEffect(() => {
    setSelectedIds(new Set());
    setBulkResult(null);
  }, [segment]);

  const toggleSelectAll = () => {
    if (selectedIds.size === segmentedCustomers.length && segmentedCustomers.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(segmentedCustomers.map((c) => c._id)));
    }
  };

  const toggleOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resolveCustomerParam = (cust, idx) => {
    const mode = bodyMappings[idx] || 'custom';
    if (mode === 'customerName') return cust.userName || 'Customer';
    if (mode === 'productName') return cust.productNameAndModel || 'RO System';
    if (mode === 'cardNumber') return cust.cardNumber || 'N/A';
    if (mode === 'nextServiceLabel') return getNextServiceInfo(cust).serviceLabel || 'Scheduled Service';
    if (mode === 'nextServiceDate') return getNextServiceInfo(cust).serviceDateFormatted || 'Upcoming';
    if (mode === 'mobileNumber') return cust.mobileNumber || '';
    return customBodyValues[idx] || '';
  };

  const sampleCustomer = segmentedCustomers[0] || {
    userName: 'Customer Name',
    productNameAndModel: 'Aqua Jade',
    cardNumber: 'EE-1024',
    mobileNumber: '9840000000',
  };

  const sampleParams = templateDetails.bodyPlaceholders.map((_, idx) =>
    resolveCustomerParam(sampleCustomer, idx)
  );

  const handleBulkSend = async () => {
    if (!selectedTemplate || selectedIds.size === 0) return;

    const chosen = segmentedCustomers.filter((c) => selectedIds.has(c._id));
    const recipients = chosen.map((cust) => {
      const bodyParams = templateDetails.bodyPlaceholders.map((_, idx) =>
        resolveCustomerParam(cust, idx)
      );
      return {
        customerId: cust._id,
        customerName: cust.userName,
        phoneNumber: normalizePhoneDigits(cust.mobileNumber),
        bodyParams,
        bodyPreview: renderTemplatePreview(selectedTemplate, [], bodyParams),
      };
    });

    setSendingBulk(true);
    setBulkResult(null);
    try {
      const res = await fetch(`${API_BASE_URL}/whatsapp/send-bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipients,
          messageType: 'template',
          templateName: selectedTemplate.name,
          languageCode: selectedTemplate.language,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBulkResult(data.data);
        // Refresh logs
        const logsRes = await fetch(`${API_BASE_URL}/whatsapp/logs?limit=150`);
        const logsJson = await logsRes.json();
        if (logsJson.success) setLogs(logsJson.data || []);
      } else {
        setErrorMsg(data.error || 'Bulk send failed');
      }
    } catch (err) {
      setErrorMsg(`Bulk send error: ${err.message}`);
    } finally {
      setSendingBulk(false);
    }
  };

  const inboundCount = useMemo(
    () => logs.filter((l) => l.direction === 'inbound').length,
    [logs]
  );

  const conversations = useMemo(() => {
    const map = new Map();
    // logs are newest-first
    logs.forEach((log) => {
      const key = normalizePhoneDigits(log.phoneNumber) || log.phoneNumber || 'unknown';
      if (!map.has(key)) {
        map.set(key, {
          phoneNumber: key,
          customerId: log.customerId || null,
          customerName: log.customerName || `+${key}`,
          hasInbound: log.direction === 'inbound',
          lastMessage: log,
          messages: [],
        });
      }
      const conv = map.get(key);
      if (log.direction === 'inbound') conv.hasInbound = true;
      if (log.customerName && conv.customerName.startsWith('+')) {
        conv.customerName = log.customerName;
      }
      if (!conv.customerId && log.customerId) {
        conv.customerId = log.customerId;
      }
      conv.messages.push(log);
    });

    const all = Array.from(map.values()).map((c) => ({
      ...c,
      messages: [...c.messages].reverse(), // oldest -> newest inside thread
    }));

    return inboxFilter === 'replies' ? all.filter((c) => c.hasInbound) : all;
  }, [logs, inboxFilter]);

  useEffect(() => {
    if (conversations.length > 0 && !conversations.some((c) => c.phoneNumber === selectedChatPhone)) {
      setSelectedChatPhone(conversations[0].phoneNumber);
    } else if (conversations.length === 0) {
      setSelectedChatPhone('');
    }
  }, [conversations, selectedChatPhone]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.phoneNumber === selectedChatPhone) || null,
    [conversations, selectedChatPhone]
  );

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!activeConversation || !replyText.trim()) return;
    setSendingReply(true);
    setReplyFeedback(null);
    try {
      const res = await fetch(`${API_BASE_URL}/whatsapp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: activeConversation.customerId,
          customerName: activeConversation.customerName,
          phoneNumber: activeConversation.phoneNumber,
          messageType: 'text',
          text: replyText.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setReplyText('');
        if (data.log) {
          setLogs((prev) => [data.log, ...prev]);
        }
      } else {
        setReplyFeedback(data.error || 'Failed to send reply');
      }
    } catch (err) {
      setReplyFeedback(`Network error: ${err.message}`);
    } finally {
      setSendingReply(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <div className="h-12 w-12 border-4 border-emerald-200 border-t-emerald-600 rounded-full animate-spin"></div>
        <p className="text-xs font-bold text-gray-400 uppercase tracking-widest animate-pulse">
          Connecting WhatsApp Business API...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 font-['Plus_Jakarta_Sans']">
      {/* Top Status Card */}
      <div className="bg-white rounded-md shadow-sm border border-gray-100 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/20">
            <FaWhatsapp size={26} />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h3 className="text-xl font-black text-gray-900 tracking-tight">
                {phoneInfo?.verified_name || 'WhatsApp Business Cloud API'}
              </h3>
              {phoneInfo?.configured ? (
                <span className="px-2.5 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200">
                  Connected • {phoneInfo.quality_rating || 'ACTIVE'}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 text-[9px] font-black uppercase tracking-widest rounded-full bg-red-50 text-red-600 border border-red-200">
                  Not Configured
                </span>
              )}
            </div>
            <p className="text-xs font-bold text-gray-400 mt-1">
              Business Number: <span className="text-gray-700">{phoneInfo?.display_phone_number || 'N/A'}</span>
              {' • '}WABA ID: <span className="text-gray-700">{phoneInfo?.wabaId || 'N/A'}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'inbox', label: `Inbox / Replies${inboundCount ? ` (${inboundCount})` : ''}` },
            { id: 'bulk', label: 'Bulk Reminders' },
            { id: 'templates', label: `Templates (${templates.length})` },
            { id: 'logs', label: `Message Logs (${logs.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`cursor-pointer px-4 py-2 rounded-md text-[10px] font-black uppercase tracking-widest transition-all ${
                activeSubTab === tab.id
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'bg-gray-50 text-gray-500 hover:bg-gray-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs font-bold text-red-600">
          {errorMsg}
        </div>
      )}

      {/* Subtab 0: Customer Replies Inbox */}
      {activeSubTab === 'inbox' && (
        <div className="space-y-4">
          {/* Webhook Setup Guide */}
          <div className="bg-indigo-50/70 border border-indigo-100 rounded-md p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-[10px] font-black text-indigo-700 uppercase tracking-widest">
                How Customer Replies Appear Here (Meta Webhook Setup)
              </p>
              <p className="text-xs text-gray-700">
                In Meta Developer Console → <strong>WhatsApp → Configuration → Webhook</strong>, set Callback URL to{' '}
                <code className="px-1.5 py-0.5 bg-white rounded border border-indigo-200 font-bold text-indigo-700">
                  {API_BASE_URL}/whatsapp/webhook
                </code>{' '}
                and subscribe to the <strong>messages</strong> webhook field.
              </p>
            </div>
            <button
              onClick={loadAll}
              className="cursor-pointer shrink-0 px-3.5 py-2 bg-white hover:bg-indigo-100 border border-indigo-200 rounded-md text-[10px] font-black uppercase tracking-widest text-indigo-700"
            >
              Refresh Inbox
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 bg-white rounded-md border border-gray-100 shadow-sm overflow-hidden min-h-[480px]">
            {/* Left: Conversation List */}
            <div className="border-b lg:border-b-0 lg:border-r border-gray-100 flex flex-col">
              <div className="p-4 border-b border-gray-100 flex items-center justify-between gap-2 bg-gray-50/60">
                <span className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                  Conversations ({conversations.length})
                </span>
                <div className="flex gap-1 bg-gray-100 p-0.5 rounded-md">
                  <button
                    type="button"
                    onClick={() => setInboxFilter('replies')}
                    className={`cursor-pointer px-2.5 py-1 text-[9px] font-black uppercase rounded ${
                      inboxFilter === 'replies'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-gray-500'
                    }`}
                  >
                    Replies
                  </button>
                  <button
                    type="button"
                    onClick={() => setInboxFilter('all')}
                    className={`cursor-pointer px-2.5 py-1 text-[9px] font-black uppercase rounded ${
                      inboxFilter === 'all'
                        ? 'bg-white text-emerald-600 shadow-sm'
                        : 'text-gray-500'
                    }`}
                  >
                    All
                  </button>
                </div>
              </div>

              <div className="divide-y divide-gray-100 max-h-[460px] overflow-y-auto">
                {conversations.length === 0 ? (
                  <div className="p-8 text-center text-xs text-gray-400 font-semibold">
                    {inboxFilter === 'replies'
                      ? 'No customer replies received yet. Once your Meta webhook is subscribed to "messages", replies appear here.'
                      : 'No conversations yet.'}
                  </div>
                ) : (
                  conversations.map((conv) => {
                    const isSelected = conv.phoneNumber === selectedChatPhone;
                    return (
                      <button
                        key={conv.phoneNumber}
                        type="button"
                        onClick={() => {
                          setSelectedChatPhone(conv.phoneNumber);
                          setReplyFeedback(null);
                        }}
                        className={`cursor-pointer w-full text-left p-4 transition-colors hover:bg-gray-50 flex flex-col gap-1 ${
                          isSelected ? 'bg-emerald-50/60 border-l-4 border-emerald-600' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-xs text-gray-900 truncate">
                            {conv.customerName}
                          </span>
                          <span className="text-[10px] text-gray-400 shrink-0">
                            {new Date(conv.lastMessage.createdAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-gray-500 truncate">
                            {conv.lastMessage.direction === 'inbound' ? '← ' : '→ '}
                            {conv.lastMessage.body}
                          </span>
                          {conv.hasInbound && (
                            <span className="shrink-0 px-1.5 py-0.5 text-[8px] font-black uppercase rounded bg-indigo-100 text-indigo-700">
                              Reply
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Chat Thread & Direct Reply */}
            <div className="lg:col-span-2 flex flex-col justify-between">
              {!activeConversation ? (
                <div className="flex-1 flex items-center justify-center p-10 text-xs text-gray-400 font-bold uppercase tracking-widest">
                  Select a conversation to view messages
                </div>
              ) : (
                <>
                  <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/40">
                    <div>
                      <h5 className="text-sm font-black text-gray-900">
                        {activeConversation.customerName}
                      </h5>
                      <p className="text-[11px] font-semibold text-gray-400">
                        +{activeConversation.phoneNumber}
                      </p>
                    </div>
                  </div>

                  <div className="flex-1 p-5 space-y-3 max-h-[360px] overflow-y-auto bg-gray-50/30">
                    {activeConversation.messages.map((msg) => {
                      const isInbound = msg.direction === 'inbound';
                      return (
                        <div
                          key={msg._id}
                          className={`flex flex-col ${isInbound ? 'items-start' : 'items-end'}`}
                        >
                          <div
                            className={`max-w-[80%] rounded-xl px-4 py-2.5 text-xs shadow-sm border ${
                              isInbound
                                ? 'bg-white border-indigo-200 text-gray-800'
                                : 'bg-emerald-600 border-emerald-600 text-white'
                            }`}
                          >
                            {msg.templateName && (
                              <p
                                className={`text-[9px] font-black uppercase tracking-wider mb-1 ${
                                  isInbound ? 'text-indigo-500' : 'text-emerald-100'
                                }`}
                              >
                                Template: {msg.templateName}
                              </p>
                            )}
                            <p className="whitespace-pre-line leading-relaxed">{msg.body}</p>
                            {msg.errorMessage && (
                              <p className="text-[10px] text-red-200 mt-1">
                                Error: {msg.errorMessage}
                              </p>
                            )}
                          </div>
                          <span className="text-[10px] text-gray-400 mt-1 px-1">
                            {new Date(msg.createdAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            • {msg.status}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={handleSendReply}
                    className="p-4 border-t border-gray-100 bg-white space-y-2"
                  >
                    {replyFeedback && (
                      <p className="text-[11px] font-bold text-red-600">{replyFeedback}</p>
                    )}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Type a reply (allowed within 24h of customer's last message)..."
                        className="flex-1 px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-md text-xs font-semibold text-gray-800 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="cursor-pointer px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-md text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5"
                      >
                        <FaWhatsapp size={14} />
                        {sendingReply ? 'Sending...' : 'Reply'}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subtab 1: Bulk Reminders */}
      {activeSubTab === 'bulk' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left: Audience Selection */}
          <div className="xl:col-span-2 bg-white rounded-md border border-gray-100 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                  1. Select Recipients ({selectedIds.size} selected)
                </h4>
                <p className="text-[11px] text-gray-400 font-semibold mt-0.5">
                  Deduplicated by mobile number ({segmentedCustomers.length} customers in segment)
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={segment}
                  onChange={(e) => setSegment(e.target.value)}
                  className="bg-gray-50 border border-gray-200 rounded-md px-3 py-2 text-xs font-bold text-gray-700 focus:outline-none focus:border-emerald-500"
                >
                  <option value="dueToday">Service Due: Today</option>
                  <option value="dueNext7Days">Service Due: Next 7 Days</option>
                  <option value="currentMonth">Service Due: Current Month</option>
                  <option value="nextMonth">Service Due: Next Month</option>
                  <option value="expiringThisMonth">Expiring This Month</option>
                  <option value="expired">Warranty Expired</option>
                  <option value="acmc_expired">ACMC Expired</option>
                  <option value="all">All Customers</option>
                </select>
                <input
                  type="text"
                  placeholder="Filter name / mobile..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="bg-white border border-gray-200 rounded-md px-3 py-2 text-xs font-semibold text-gray-700 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="max-h-[480px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase tracking-widest font-black sticky top-0">
                  <tr>
                    <th className="px-5 py-3.5 w-10">
                      <input
                        type="checkbox"
                        checked={
                          segmentedCustomers.length > 0 &&
                          selectedIds.size === segmentedCustomers.length
                        }
                        onChange={toggleSelectAll}
                        className="accent-emerald-600 cursor-pointer"
                      />
                    </th>
                    <th className="px-4 py-3.5">Customer</th>
                    <th className="px-4 py-3.5">WhatsApp Number</th>
                    <th className="px-4 py-3.5">Product</th>
                    <th className="px-4 py-3.5">Next Service</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {segmentedCustomers.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="px-6 py-12 text-center text-gray-400 font-bold">
                        No customers match this segment.
                      </td>
                    </tr>
                  ) : (
                    segmentedCustomers.map((cust) => {
                      const nextSvc = getNextServiceInfo(cust);
                      return (
                        <tr
                          key={cust._id}
                          onClick={() => toggleOne(cust._id)}
                          className={`cursor-pointer hover:bg-emerald-50/40 transition-colors ${
                            selectedIds.has(cust._id) ? 'bg-emerald-50/60' : ''
                          }`}
                        >
                          <td className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedIds.has(cust._id)}
                              onChange={() => toggleOne(cust._id)}
                              className="accent-emerald-600 cursor-pointer"
                            />
                          </td>
                          <td className="px-4 py-3 font-bold text-gray-900">{cust.userName}</td>
                          <td className="px-4 py-3 font-semibold text-gray-600">
                            +{normalizePhoneDigits(cust.mobileNumber)}
                          </td>
                          <td className="px-4 py-3 text-gray-600">
                            {cust.productNameAndModel || 'RO System'}
                          </td>
                          <td className="px-4 py-3 text-gray-600">
                            {nextSvc.serviceLabel ? (
                              <span className="inline-flex flex-col">
                                <span className="font-bold text-gray-800">{nextSvc.serviceLabel}</span>
                                <span className="text-[10px] text-gray-400">{nextSvc.serviceDateFormatted}</span>
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Template & Dispatch */}
          <div className="bg-white rounded-md border border-gray-100 shadow-sm p-5 space-y-4 h-fit">
            <h4 className="text-sm font-black text-gray-900 uppercase tracking-wider">
              2. Configure Template & Send
            </h4>

            <div>
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1.5">
                Approved Template
              </label>
              <select
                value={selectedTemplateKey}
                onChange={(e) => setSelectedTemplateKey(e.target.value)}
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-md text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-500"
              >
                {approvedTemplates.map((tpl) => (
                  <option
                    key={`${tpl.name}::${tpl.language}`}
                    value={`${tpl.name}::${tpl.language}`}
                  >
                    {tpl.name} ({tpl.language})
                  </option>
                ))}
              </select>
            </div>

            {templateDetails.bodyPlaceholders.length > 0 && (
              <div className="space-y-2.5 p-3.5 bg-gray-50 rounded-lg border border-gray-100">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                  Variable Mapping
                </p>
                {templateDetails.bodyPlaceholders.map((num, idx) => {
                  const fieldLabel = templateFieldLabels.bodyLabels[idx] || `Field ${num}`;
                  return (
                  <div key={num} className="space-y-1">
                    <label className="text-[10px] font-bold text-gray-500">
                      {fieldLabel}
                    </label>
                    <select
                      value={bodyMappings[idx] || 'custom'}
                      onChange={(e) => {
                        const next = [...bodyMappings];
                        next[idx] = e.target.value;
                        setBodyMappings(next);
                      }}
                      className="w-full px-2.5 py-2 bg-white border border-gray-200 rounded text-xs font-semibold text-gray-700"
                    >
                      <option value="customerName">Customer Name</option>
                      <option value="productName">Product & Model</option>
                      <option value="cardNumber">Card Number</option>
                      <option value="nextServiceLabel">Next Service (e.g. Service 1)</option>
                      <option value="nextServiceDate">Next Service Date</option>
                      <option value="mobileNumber">Mobile Number</option>
                      <option value="custom">Custom Fixed Text</option>
                    </select>
                    {bodyMappings[idx] === 'custom' && (
                      <input
                        type="text"
                        value={customBodyValues[idx] || ''}
                        onChange={(e) => {
                          const next = [...customBodyValues];
                          next[idx] = e.target.value;
                          setCustomBodyValues(next);
                        }}
                        placeholder={`Enter ${fieldLabel.toLowerCase()}`}
                        className="w-full px-2.5 py-2 bg-white border border-gray-200 rounded text-xs font-semibold text-gray-700"
                      />
                    )}
                  </div>
                  );
                })}
              </div>
            )}

            {selectedTemplate && (
              <div className="p-3.5 bg-emerald-50/60 border border-emerald-100 rounded-lg">
                <p className="text-[9px] font-black text-emerald-700 uppercase tracking-widest mb-1">
                  Sample Preview
                </p>
                <p className="text-xs text-gray-700 whitespace-pre-line leading-relaxed">
                  {renderTemplatePreview(selectedTemplate, [], sampleParams)}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={handleBulkSend}
              disabled={sendingBulk || selectedIds.size === 0 || !selectedTemplate}
              className="cursor-pointer w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-md text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-all"
            >
              <FaWhatsapp size={16} />
              {sendingBulk
                ? 'Sending Campaign...'
                : `Send to ${selectedIds.size} Selected`}
            </button>

            {bulkResult && (
              <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-lg text-xs space-y-1">
                <p className="font-black text-gray-800">
                  Campaign Finished: {bulkResult.sentCount} Sent, {bulkResult.failedCount} Failed
                </p>
                {bulkResult.failedCount > 0 && (
                  <div className="max-h-28 overflow-y-auto text-[11px] text-red-600 space-y-0.5 pt-1">
                    {bulkResult.results
                      .filter((r) => !r.success)
                      .map((r, i) => (
                        <div key={i}>
                          {r.customerName} (+{r.phoneNumber}): {r.error}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtab 2: Meta Templates */}
      {activeSubTab === 'templates' && (
        <div className="bg-white rounded-md border border-gray-100 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-black text-gray-900 uppercase tracking-wider">
                WhatsApp Business Message Templates
              </h4>
              <p className="text-xs text-gray-400 font-semibold mt-0.5">
                Synced directly from Meta WABA {phoneInfo?.wabaId}. Create & approve additional service reminder templates in Meta Business Manager.
              </p>
            </div>
            <button
              onClick={loadAll}
              className="cursor-pointer px-3.5 py-2 bg-gray-100 hover:bg-gray-200 rounded-md text-[10px] font-black uppercase tracking-widest text-gray-700"
            >
              Refresh Templates
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => {
              const details = extractTemplateDetails(tpl);
              return (
                <div
                  key={tpl.id || `${tpl.name}-${tpl.language}`}
                  className="p-4 border border-gray-100 rounded-xl bg-gray-50/50 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-sm text-gray-900">{tpl.name}</span>
                    <span
                      className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                        tpl.status === 'APPROVED'
                          ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                          : 'bg-amber-50 text-amber-600 border-amber-200'
                      }`}
                    >
                      {tpl.status}
                    </span>
                  </div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                    {tpl.category} • {tpl.language}
                  </p>
                  {details.headerText && (
                    <p className="text-xs font-bold text-gray-800">{details.headerText}</p>
                  )}
                  <p className="text-xs text-gray-600 whitespace-pre-line">
                    {details.bodyText}
                  </p>
                  {details.footerText && (
                    <p className="text-[10px] text-gray-400">{details.footerText}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Subtab 3: Message Logs */}
      {activeSubTab === 'logs' && (
        <div className="bg-white rounded-md border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-gray-100 flex items-center justify-between">
            <h4 className="text-sm font-black text-gray-900 uppercase tracking-wider">
              WhatsApp API Delivery & Message Logs
            </h4>
            <button
              onClick={loadAll}
              className="cursor-pointer px-3.5 py-2 bg-gray-100 hover:bg-gray-200 rounded-md text-[10px] font-black uppercase tracking-widest text-gray-700"
            >
              Refresh Logs
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-400 text-[10px] uppercase tracking-widest font-black">
                <tr>
                  <th className="px-6 py-4">Time</th>
                  <th className="px-6 py-4">Customer</th>
                  <th className="px-6 py-4">Phone</th>
                  <th className="px-6 py-4">Type / Template</th>
                  <th className="px-6 py-4">Message</th>
                  <th className="px-6 py-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-12 text-center text-gray-400 font-bold">
                      No WhatsApp messages logged yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((item) => (
                    <tr key={item._id} className="hover:bg-gray-50/60">
                      <td className="px-6 py-3.5 text-gray-500 whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-6 py-3.5 font-bold text-gray-900">
                        {item.customerName || '—'}
                      </td>
                      <td className="px-6 py-3.5 font-semibold text-gray-600">
                        +{item.phoneNumber}
                      </td>
                      <td className="px-6 py-3.5 text-gray-700 font-semibold">
                        {item.direction === 'inbound'
                          ? 'Inbound'
                          : item.templateName || 'Custom Text'}
                      </td>
                      <td className="px-6 py-3.5 text-gray-600 max-w-md whitespace-pre-line">
                        {item.body}
                        {item.errorMessage && (
                          <div className="text-[10px] text-red-500 font-semibold mt-1">
                            {item.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full border ${getStatusBadgeStyle(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default WhatsAppCenter;
