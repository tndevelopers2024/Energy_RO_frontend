import { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { FaWhatsapp } from 'react-icons/fa';
import ServiceModal from './ServiceModal';
import CustomerDetailsModal from './CustomerDetailsModal';
import EditCustomerModal from './EditCustomerModal';
import DateRangePicker from './DateRangePicker';
import DeleteConfirmModal from './DeleteConfirmModal';
import WhatsAppModal from './WhatsAppModal';
import Pagination from './Pagination';
import API_BASE_URL from '../apiConfig';

const addOneYear = (dateVal) => {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  d.setFullYear(d.getFullYear() + 1);
  return d;
};

const getCustomerExpiryDate = (cust) => {
  if (!cust) return null;
  if (cust.isACMC) {
    if (cust.acmcExpiryDate) return new Date(cust.acmcExpiryDate);
    if (cust.acmcStartDate) return addOneYear(cust.acmcStartDate);
    return null;
  }
  if (cust.customerType === 'Outside Customer') return null;
  if (cust.dateOfInstallationOrService) {
    return addOneYear(cust.dateOfInstallationOrService);
  }
  return null;
};

const CustomerTable = () => {
  const location = useLocation();
  const initialTab = location.state?.activeTab || 'all';

  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState('default');

  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const [modalData, setModalData] = useState({
    isOpen: false,
    customerId: null,
    customerName: '',
    serviceIndex: null,
    isACMC: false
  });
  const [detailsModal, setDetailsModal] = useState({
    isOpen: false,
    customer: null
  });
  const [editModal, setEditModal] = useState({
    isOpen: false,
    customer: null
  });
  const [deleteConfirm, setDeleteConfirm] = useState({
    isOpen: false,
    customerId: null,
    customerName: ''
  });
  const [whatsAppModal, setWhatsAppModal] = useState({
    isOpen: false,
    customer: null
  });

  const calculateServiceDates = (installationDate) => {
    if (!installationDate) return [];
    const baseDate = new Date(installationDate);
    return [4, 8, 12].map(months => {
      const d = new Date(baseDate);
      d.setMonth(d.getMonth() + months);
      return d;
    });
  };

  const calculateAcmcDates = (acmcStartDate) => {
    if (!acmcStartDate) return [];
    const baseDate = new Date(acmcStartDate);
    return [4, 8, 12].map(months => {
      const d = new Date(baseDate);
      d.setMonth(d.getMonth() + months);
      return d;
    });
  };

  const getFilteredCustomers = () => {
    let filtered = [...customers];

    // 1. Tab Filtering (Category & Service Schedule)
    if (activeTab !== 'all') {
      const now = new Date();
      if (activeTab === 'acmc') {
        filtered = filtered.filter(c => {
          if (!c.isACMC) return false;
          const isCompleted = c.acmcServicesCompleted?.length === 3 && c.acmcServicesCompleted.every(status => status === true);
          const isExpired = c.acmcExpiryDate && new Date(c.acmcExpiryDate) < new Date();
          return !isCompleted && !isExpired;
        });
      }
      else if (activeTab === 'warranty') {
        const oneYearAgo = new Date();
        oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
        filtered = filtered.filter(c => {
          if (c.isACMC || c.type !== 'Installation' || !c.dateOfInstallationOrService || c.customerType === 'Outside Customer') return false;
          const isCompleted = c.servicesCompleted?.length === 3 && c.servicesCompleted.every(status => status === true);
          return new Date(c.dateOfInstallationOrService) > oneYearAgo && !isCompleted;
        });
      }
      else if (activeTab === 'expired') {
        const oneYearAgo = new Date();
        oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
        filtered = filtered.filter(c => {
          if (c.isACMC || c.customerType === 'Outside Customer') return false;
          
          if (!c.dateOfInstallationOrService) return false;
          const isCompleted = c.servicesCompleted?.length === 3 && c.servicesCompleted.every(status => status === true);
          const isExpired = new Date(c.dateOfInstallationOrService) <= oneYearAgo;
          return isCompleted || isExpired;
        });
      }
      else if (activeTab === 'acmc_expired') {
        filtered = filtered.filter(c => {
          if (!c.isACMC) return false;
          const isCompleted = c.acmcServicesCompleted?.length === 3 && c.acmcServicesCompleted.every(status => status === true);
          const isExpired = c.acmcExpiryDate && new Date(c.acmcExpiryDate) < new Date();
          return isCompleted || isExpired;
        });
      }
      else if (activeTab === 'expiringThisMonth') {
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();

        filtered = filtered.filter(cust => {
          const expiryDate = getCustomerExpiryDate(cust);
          return (
            expiryDate &&
            !isNaN(expiryDate.getTime()) &&
            expiryDate.getFullYear() === currentYear &&
            expiryDate.getMonth() === currentMonth
          );
        });
      }
      else if (activeTab === 'currentMonth') {
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();

        filtered = filtered.filter(cust => {
          if (cust.customerType === 'Outside Customer' && !cust.isACMC) return false;
          const isACMC = cust.isACMC;
          const services = isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
          const nextIdx = services?.findIndex(status => !status);
          if (nextIdx === -1) return false;

          const baseDate = isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
          const serviceDates = isACMC ? calculateAcmcDates(baseDate) : calculateServiceDates(baseDate);
          const serviceDate = serviceDates[nextIdx];
          return serviceDate &&
            serviceDate.getFullYear() === currentYear &&
            serviceDate.getMonth() === currentMonth;
        });
      }
      else if (activeTab === 'nextMonth') {
        const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const nextMonthYear = nextMonthDate.getFullYear();
        const nextMonthVal = nextMonthDate.getMonth();

        filtered = filtered.filter(cust => {
          if (cust.customerType === 'Outside Customer' && !cust.isACMC) return false;
          const isACMC = cust.isACMC;
          const services = isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
          const nextIdx = services?.findIndex(status => !status);
          if (nextIdx === -1) return false;

          const baseDate = isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
          const serviceDates = isACMC ? calculateAcmcDates(baseDate) : calculateServiceDates(baseDate);
          const serviceDate = serviceDates[nextIdx];
          return serviceDate &&
            serviceDate.getFullYear() === nextMonthYear &&
            serviceDate.getMonth() === nextMonthVal;
        });
      }
    }

    // 2. Search Term Filtering
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(cust =>
        cust.userName?.toLowerCase().includes(term) ||
        cust.mobileNumber?.includes(term) ||
        cust.orderNo?.toLowerCase().includes(term) ||
        cust.cardNumber?.toLowerCase().includes(term)
      );
    }

    // 3. Date Range Filtering (context-aware per active tab)
    const parseLocalDate = (dateStr) => {
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Date(y, m - 1, d);
    };

    const getFilterDateForCustomer = (cust) => {
      if (activeTab === 'expired') {
        if (!cust.dateOfInstallationOrService) return null;
        const d = new Date(cust.dateOfInstallationOrService);
        d.setFullYear(d.getFullYear() + 1);
        return d;
      }
      if (activeTab === 'acmc_expired') {
        if (cust.acmcExpiryDate) return new Date(cust.acmcExpiryDate);
        if (cust.acmcStartDate) {
          const d = new Date(cust.acmcStartDate);
          d.setFullYear(d.getFullYear() + 1);
          return d;
        }
        return null;
      }
      if (activeTab === 'expiringThisMonth') {
        return getCustomerExpiryDate(cust);
      }
      if (activeTab === 'currentMonth' || activeTab === 'nextMonth') {
        const isACMC = cust.isACMC;
        const services = isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
        const nextIdx = services?.findIndex(status => !status);
        if (nextIdx === undefined || nextIdx === -1) return null;
        const baseDate = isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
        const serviceDates = isACMC ? calculateAcmcDates(baseDate) : calculateServiceDates(baseDate);
        return serviceDates[nextIdx] || null;
      }
      return cust.dateOfInstallationOrService ? new Date(cust.dateOfInstallationOrService) : null;
    };

    if (startDate) {
      const start = parseLocalDate(startDate);
      start.setHours(0, 0, 0, 0);
      filtered = filtered.filter(cust => {
        const targetDate = getFilterDateForCustomer(cust);
        return targetDate && !isNaN(targetDate.getTime()) && targetDate >= start;
      });
    }
    if (endDate) {
      const end = parseLocalDate(endDate);
      end.setHours(23, 59, 59, 999);
      filtered = filtered.filter(cust => {
        const targetDate = getFilterDateForCustomer(cust);
        return targetDate && !isNaN(targetDate.getTime()) && targetDate <= end;
      });
    }

    return filtered;
  };

  const filteredCustomers = getFilteredCustomers();

  // 4. Group customers by mobile number for a cleaner table view
  const groupedCustomers = useMemo(() => {
    const groups = new Map();
    
    filteredCustomers.forEach(cust => {
      const key = cust.mobileNumber || cust._id; // Fallback to ID if no mobile
      if (!groups.has(key)) {
        groups.set(key, {
          id: key,
          userName: cust.userName,
          mobileNumber: cust.mobileNumber,
          records: []
        });
      }
      groups.get(key).records.push(cust);
    });
    
    return Array.from(groups.values());
  }, [filteredCustomers]);

  const getNextServiceTimestamp = (cust) => {
    if (!cust) return null;
    if (cust.customerType === 'Outside Customer' && !cust.isACMC) return null;
    const isACMC = cust.isACMC;
    const services = isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
    const nextIdx = services?.findIndex(status => !status);
    if (nextIdx === undefined || nextIdx === -1) return null;
    const baseDate = isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
    const serviceDates = isACMC ? calculateAcmcDates(baseDate) : calculateServiceDates(baseDate);
    const serviceDate = serviceDates[nextIdx];
    return serviceDate ? serviceDate.getTime() : null;
  };

  const sortedCustomers = useMemo(() => {
    if (sortBy === 'default') return groupedCustomers;
    const list = [...groupedCustomers];
    const compareNullableNumbers = (aVal, bVal, asc = true) => {
      if (aVal === null && bVal === null) return 0;
      if (aVal === null) return 1;
      if (bVal === null) return -1;
      return asc ? aVal - bVal : bVal - aVal;
    };

    list.sort((a, b) => {
      const recA = a.records[0];
      const recB = b.records[0];
      switch (sortBy) {
        case 'name_asc':
          return (a.userName || '').localeCompare(b.userName || '', undefined, { sensitivity: 'base' });
        case 'name_desc':
          return (b.userName || '').localeCompare(a.userName || '', undefined, { sensitivity: 'base' });
        case 'date_asc':
        case 'date_desc': {
          const tA = recA?.dateOfInstallationOrService ? new Date(recA.dateOfInstallationOrService).getTime() : null;
          const tB = recB?.dateOfInstallationOrService ? new Date(recB.dateOfInstallationOrService).getTime() : null;
          return compareNullableNumbers(tA, tB, sortBy === 'date_asc');
        }
        case 'due_asc':
        case 'due_desc': {
          const dA = getNextServiceTimestamp(recA);
          const dB = getNextServiceTimestamp(recB);
          return compareNullableNumbers(dA, dB, sortBy === 'due_asc');
        }
        default:
          return 0;
      }
    });
    return list;
  }, [groupedCustomers, sortBy]);

  // Pagination Logic
  const totalItems = sortedCustomers.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, startDate, endDate, activeTab, sortBy]);

  const pagedCustomers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return sortedCustomers.slice(start, start + itemsPerPage);
  }, [sortedCustomers, currentPage, itemsPerPage]);

  const fetchCustomers = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/customers`);
      const data = await res.json();
      if (data.success) {
        setCustomers(data.data);
      }
    } catch (error) {
      console.error("Failed to fetch customers", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, []);

  const handleDeleteClick = (customerId, customerName) => {
    setDeleteConfirm({
      isOpen: true,
      customerId,
      customerName
    });
  };

  const handleConfirmDelete = async () => {
    const { customerId } = deleteConfirm;
    try {
      const res = await fetch(`${API_BASE_URL}/customers/${customerId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setDeleteConfirm({ isOpen: false, customerId: null, customerName: '' });
        fetchCustomers();
      }
    } catch (error) {
      console.error("Failed to delete customer", error);
    }
  };

  const openServiceModal = (customerId, customerName, serviceIndex, isACMC) => {
    setModalData({
      isOpen: true,
      customerId,
      customerName,
      serviceIndex,
      isACMC,
      initialData: null
    });
  };

  const handleEditService = (customerId, serviceIndex, isACMC, report) => {
    setModalData({
      isOpen: true,
      customerId,
      customerName: detailsModal.customer?.userName || '',
      serviceIndex,
      isACMC,
      initialData: report
    });
  };

  const handleServiceSubmit = async (reportData) => {
    try {
      const { customerId, serviceIndex, isACMC } = modalData;
      const res = await fetch(`${API_BASE_URL}/customers/${customerId}/services/${serviceIndex}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...reportData, isACMC }),
      });

      const data = await res.json();
      if (data.success) {
        setModalData(prev => ({ ...prev, isOpen: false }));
        // If details modal is open, refresh the selected customer data
        if (detailsModal.isOpen && detailsModal.customer?._id === customerId) {
          const updatedCustomer = data.data; // Server returns updated customer
          setDetailsModal(prev => ({ ...prev, customer: updatedCustomer }));
        }
        fetchCustomers();
      }
    } catch (error) {
      console.error("Failed to update service status", error);
    }
  };

  const handleEditUpdate = async (customerId, updatedData) => {
    try {
      const res = await fetch(`${API_BASE_URL}/customers/${customerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedData),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to update customer');
      }

      if (data.success) {
        setEditModal({ isOpen: false, customer: null });
        fetchCustomers();
      }
    } catch (error) {
      console.error("Failed to update customer", error);
      throw error;
    }
  };

  if (loading) {
    return (
      <div className="p-20 text-center flex flex-col items-center justify-center gap-4">
        <div className="h-12 w-12 border-4 border-[#D15616]/10 border-t-[#D15616] rounded-full animate-spin"></div>
        <p className="text-sm font-bold text-gray-400 uppercase tracking-widest animate-pulse">Loading Records...</p>
      </div>
    );
  }

  const clearFilters = () => {
    setSearchTerm('');
    setStartDate('');
    setEndDate('');
    setActiveTab('all');
    setSortBy('default');
  };

  const toggleColumnSort = (ascKey, descKey) => {
    setSortBy(prev => (prev === ascKey ? descKey : prev === descKey ? 'default' : ascKey));
  };

  const exportToCSV = () => {
    // For CSV, we'll keep it as individual records (not grouped) for better data analysis
    const headers = [
      'Customer Name',
      'Mobile Number',
      'Email',
      'Door No',
      'Street Name',
      'Area',
      'Pincode',
      'Full Address',
      'Product & Model',
      'Unit Serial No',
      'Card No',
      'Order ID',
      'Installation Date',
      'Type',
      'Occupation',
      'Date of Birth',
      'Wedding Anniversary',
      'Location Link',
      'ACMC Status',
      'ACMC Start Date',
      'Next Service Due',
      'Next Service Date'
    ];

    const rows = filteredCustomers.map(cust => {
      const isACMC = cust.isACMC;
      const services = isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
      const nextIdx = services?.findIndex(status => !status);
      const isAllDone = nextIdx === -1;
      const baseDate = isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
      const serviceDate = !isAllDone ? (isACMC ? calculateAcmcDates(baseDate) : calculateServiceDates(baseDate))[nextIdx] : null;

      const nextServiceLabel = !isAllDone
        ? (isACMC ? `ACMC Service ${nextIdx + 1}` : `Service ${nextIdx + 1}`)
        : (isACMC ? 'ACMC Expired' : 'Warranty Expired');

      const nextServiceDate = serviceDate
        ? serviceDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
        : 'N/A';

      const escape = (str) => `"${String(str || '').replace(/"/g, '""')}"`;

      return [
        escape(cust.userName),
        escape(cust.mobileNumber),
        escape(cust.email),
        escape(cust.doorNo),
        escape(cust.street),
        escape(cust.area),
        escape(cust.pincode),
        escape(cust.address),
        escape(cust.productNameAndModel),
        escape(cust.unitSerialNumber),
        escape(cust.cardNumber),
        escape(cust.orderNo),
        escape(cust.dateOfInstallationOrService ? new Date(cust.dateOfInstallationOrService).toLocaleDateString() : ''),
        escape(cust.type),
        escape(cust.occupation),
        escape(cust.dob ? new Date(cust.dob).toLocaleDateString() : ''),
        escape(cust.weddingAnniversary ? new Date(cust.weddingAnniversary).toLocaleDateString() : ''),
        escape(cust.locationLink),
        escape(isACMC ? 'Yes' : 'No'),
        escape(cust.acmcStartDate ? new Date(cust.acmcStartDate).toLocaleDateString() : ''),
        escape(nextServiceLabel),
        escape(nextServiceDate)
      ];
    });

    const csvContent = "\uFEFF" + [
      headers.join(','),
      ...rows.map(row => row.join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `energy_records_${activeTab}_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="bg-white rounded-md shadow-2xl shadow-gray-200/50 border border-gray-50 font-['Plus_Jakarta_Sans']">
      <div className="px-8 py-6 border-b border-gray-100 flex flex-col md:flex-row justify-between items-start md:items-center bg-white">
        <div>
          <h3 className="text-2xl font-black text-gray-900 tracking-tight">Recent Records</h3>
          <p className="text-[11px] text-gray-400 font-bold uppercase tracking-widest mt-1 opacity-70">Management Console</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-4 md:mt-0">
          {/* Search Box - to left side of sort button */}
          <div className="relative group w-52 sm:w-64">
            <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-[#D15616] transition-colors" viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="2.5" fill="none"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input
              type="text"
              placeholder="Search Name, Mobile, Card, ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white border border-gray-200 rounded-md pl-9 pr-4 py-2 text-xs font-bold text-gray-800 focus:outline-none focus:border-[#D15616] focus:ring-4 focus:ring-[#D15616]/5 transition-all outline-none placeholder:text-gray-300 placeholder:font-black placeholder:uppercase placeholder:tracking-widest placeholder:text-[9px]"
            />
          </div>

          {/* Sort By Dropdown */}
          <div className="relative">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort records by"
              className="bg-white border border-gray-200 rounded-md pl-3 pr-8 py-2 text-[11px] font-bold text-gray-700 focus:outline-none focus:border-[#D15616] focus:ring-4 focus:ring-[#D15616]/5 transition-all appearance-none cursor-pointer shadow-sm"
            >
              <option value="default">Sort: Default</option>
              <option value="date_desc">Date: Newest First</option>
              <option value="date_asc">Date: Oldest First</option>
              <option value="name_asc">Name: A → Z</option>
              <option value="name_desc">Name: Z → A</option>
              <option value="due_asc">Next Service: Soonest</option>
              <option value="due_desc">Next Service: Latest</option>
            </select>
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
              <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="2.5" fill="none">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </div>
          </div>

          <button
            onClick={exportToCSV}
            className="cursor-pointer flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-md text-[10px] font-black uppercase tracking-widest hover:bg-emerald-600 hover:text-white transition-all duration-300 shadow-sm"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="3" fill="none"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
            Export CSV
          </button>
          <div className="text-xl font-black text-[#D15616] bg-[#D15616]/10 px-4 py-2 rounded-md border border-[#D15616]/5 uppercase tracking-tighter">
            {filteredCustomers.length} <span className='!text-[16px] font-bold'>Users</span>
          </div>
          {(searchTerm || startDate || endDate || activeTab !== 'all' || sortBy !== 'default') && (
            <button
              onClick={clearFilters}
              className="cursor-pointer text-[10px] font-black text-gray-400 hover:text-[#D15616] uppercase tracking-widest transition-colors flex items-center gap-1.5 px-3 py-2 hover:bg-[#D15616]/5 rounded-md"
            >
              <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="3" fill="none"><path d="M18 6L6 18M6 6l12 12"></path></svg>
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Advanced Filtering Toolbar */}
      <div className="px-4 py-5 bg-[var(--bg-main)]/30 border-b border-gray-100 flex flex-col xl:flex-row gap-6 justify-between items-center">
        {/* Left: Service Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-[var(--bg-main)]/50 rounded-lg w-fit overflow-x-auto custom-scrollbar-hide whitespace-nowrap">
          {[
            { id: 'all', label: 'All Records' },
            { id: 'warranty', label: 'In Warranty' },
            { id: 'acmc', label: 'ACMC' },
            { id: 'expired', label: 'Warranty Expired' },
            { id: 'acmc_expired', label: 'ACMC Expired' },
            { id: 'expiringThisMonth', label: 'This Month Expiring' },
            { id: 'currentMonth', label: 'Current Month Service' },
            { id: 'nextMonth', label: 'Next Month Service' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`cursor-pointer px-2 py-2 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${activeTab === tab.id
                ? 'bg-white text-[#D15616] shadow-md shadow-gray-200/50'
                : 'text-gray-400 hover:text-gray-600 hover:bg-gray-50'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Right: Stylish Date Range */}
        <div className="flex items-center">
          {/* Unified Date Range Picker */}
          <DateRangePicker
            startDate={startDate}
            endDate={endDate}
            onRangeSelect={(start, end) => {
              const toLocalDateStr = (d) => {
                if (!d) return '';
                return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
              };
              setStartDate(toLocalDateStr(start));
              setEndDate(toLocalDateStr(end));
            }}
          />
        </div>
      </div>

      <div className="overflow-x-auto scrollbar-thin scrollbar-thumb-gray-200">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50/50 text-gray-400 text-[10px] uppercase tracking-[0.2em] font-black">
            <tr>
              <th
                onClick={() => toggleColumnSort('name_asc', 'name_desc')}
                className="px-8 py-5 min-w-[180px] cursor-pointer select-none hover:text-[#D15616] transition-colors"
                title="Click to sort by Customer Name"
              >
                <span className="inline-flex items-center gap-1.5">
                  Customer Name
                  {sortBy === 'name_asc' && <span className="text-[#D15616]">↑</span>}
                  {sortBy === 'name_desc' && <span className="text-[#D15616]">↓</span>}
                </span>
              </th>
              <th className="px-8 py-5 min-w-[150px]">Mobile Number</th>
              <th className="px-8 py-5 min-w-[180px]">Product & Model</th>
              <th
                onClick={() => toggleColumnSort('date_desc', 'date_asc')}
                className="px-8 py-5 min-w-[150px] cursor-pointer select-none hover:text-[#D15616] transition-colors"
                title="Click to sort by Date"
              >
                <span className="inline-flex items-center gap-1.5">
                  Installation Date
                  {sortBy === 'date_asc' && <span className="text-[#D15616]">↑</span>}
                  {sortBy === 'date_desc' && <span className="text-[#D15616]">↓</span>}
                </span>
              </th>
              <th
                onClick={() => toggleColumnSort('due_asc', 'due_desc')}
                className="px-8 py-5 text-center min-w-[200px] cursor-pointer select-none hover:text-[#D15616] transition-colors"
                title="Click to sort by Next Service Due"
              >
                <span className="inline-flex items-center justify-center gap-1.5">
                  Next Service Due
                  {sortBy === 'due_asc' && <span className="text-[#D15616]">↑</span>}
                  {sortBy === 'due_desc' && <span className="text-[#D15616]">↓</span>}
                </span>
              </th>
              <th className="px-8 py-5 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--bg-main)]">
            {pagedCustomers.length === 0 ? (
              <tr>
                <td colSpan="7" className="px-10 py-24 text-center">
                  <div className="flex flex-col items-center justify-center gap-4 grayscale opacity-40">
                    <svg viewBox="0 0 24 24" width="48" height="48" stroke="currentColor" strokeWidth="1" fill="none"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
                    <p className="text-sm font-bold text-gray-500 uppercase tracking-widest pt-4">
                      {activeTab === 'expiringThisMonth' ? 'No records expiring this month.' : 'No upcoming services for this period.'}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              pagedCustomers.map((group) => (
                <CustomerRow 
                  key={group.id} 
                  group={group} 
                  openServiceModal={openServiceModal}
                  setDetailsModal={setDetailsModal}
                  setEditModal={setEditModal}
                  handleDeleteClick={handleDeleteClick}
                  setWhatsAppModal={setWhatsAppModal}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        itemsPerPage={itemsPerPage}
        onPageChange={setCurrentPage}
        onItemsPerPageChange={setItemsPerPage}
      />

      <ServiceModal
        isOpen={modalData.isOpen}
        customerName={modalData.customerName}
        serviceIndex={modalData.serviceIndex}
        isACMC={modalData.isACMC}
        initialData={modalData.initialData}
        onClose={() => setModalData(prev => ({ ...prev, isOpen: false }))}
        onSubmit={handleServiceSubmit}
      />

      <CustomerDetailsModal
        isOpen={detailsModal.isOpen}
        customer={detailsModal.customer}
        onClose={() => setDetailsModal({ isOpen: false, customer: null })}
        onEditService={handleEditService}
      />

      <EditCustomerModal
        isOpen={editModal.isOpen}
        customer={editModal.customer}
        onClose={() => setEditModal({ isOpen: false, customer: null })}
        onUpdate={handleEditUpdate}
      />

      <DeleteConfirmModal
        isOpen={deleteConfirm.isOpen}
        customerName={deleteConfirm.customerName}
        onClose={() => setDeleteConfirm({ isOpen: false, customerId: null, customerName: '' })}
        onConfirm={handleConfirmDelete}
      />

      <WhatsAppModal
        isOpen={whatsAppModal.isOpen}
        customer={whatsAppModal.customer}
        onClose={() => setWhatsAppModal({ isOpen: false, customer: null })}
      />

    </div>
  );
};

// --- Sub-component to handle grouped row logic ---
const CustomerRow = ({ group, openServiceModal, setDetailsModal, setEditModal, handleDeleteClick, setWhatsAppModal }) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const cust = group.records[selectedIndex];
  
  // Calculate service dates for the currently selected product
  const calculateServiceDates = (installationDate) => {
    if (!installationDate) return [];
    const baseDate = new Date(installationDate);
    return [4, 8, 12].map(months => {
      const d = new Date(baseDate);
      d.setMonth(d.getMonth() + months);
      return d;
    });
  };

  const calculateAcmcDates = (acmcStartDate) => {
    if (!acmcStartDate) return [];
    const baseDate = new Date(acmcStartDate);
    return [4, 8, 12].map(months => {
      const d = new Date(baseDate);
      d.setMonth(d.getMonth() + months);
      return d;
    });
  };

  const isACMC = cust.isACMC;
  const isOutside = cust.customerType === 'Outside Customer';
  const services = isACMC ? cust.acmcServicesCompleted : cust.servicesCompleted;
  const nextIdx = services?.findIndex(status => !status);
  const isAllDone = isOutside && !isACMC ? true : nextIdx === -1;

  const baseDate = isACMC ? cust.acmcStartDate : cust.dateOfInstallationOrService;
  const serviceDates = isACMC ? calculateAcmcDates(baseDate) : calculateServiceDates(baseDate);
  const serviceDate = !isAllDone ? serviceDates[nextIdx] : null;
  const isPast = serviceDate && serviceDate < new Date();
  
  const isAcmcExpiredOrCompleted = isACMC && (
    (cust.acmcExpiryDate && new Date() > new Date(cust.acmcExpiryDate)) ||
    isAllDone
  );

  const addOneYear = (dateVal) => {
    const d = new Date(dateVal);
    d.setFullYear(d.getFullYear() + 1);
    return d;
  };

  const formatExpiryStatus = (dateObj) => {
    if (!dateObj || isNaN(dateObj.getTime())) return null;
    const formatted = dateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return dateObj < new Date() ? `Expired ${formatted}` : `Expires ${formatted}`;
  };

  const acmcExpiryDateObj = cust.acmcExpiryDate
    ? new Date(cust.acmcExpiryDate)
    : (isACMC && cust.acmcStartDate ? addOneYear(cust.acmcStartDate) : null);
  const warrantyExpiryDateObj = !isACMC && cust.dateOfInstallationOrService
    ? addOneYear(cust.dateOfInstallationOrService)
    : null;

  const acmcExpiryStatusText = formatExpiryStatus(acmcExpiryDateObj);
  const expiryStatusText = isACMC ? acmcExpiryStatusText : formatExpiryStatus(warrantyExpiryDateObj);

  return (
    <tr className="hover:bg-[#D15616]/5 transition-all duration-300 group">
      {/* Customer Name */}
      <td className="px-8 py-5">
        <div className="flex flex-col gap-1.5 items-start">
          <div 
            onClick={() => setDetailsModal({ isOpen: true, customer: cust })}
            className="font-bold text-gray-900 text-sm flex items-center gap-2 cursor-pointer hover:text-[#D15616] hover:underline transition-all"
          >
            {cust.userName}
            <span className="h-1 w-1 rounded-full bg-[#D15616] opacity-0 group-hover:opacity-100 transition-opacity"></span>
            {group.records.length > 1 && (
              <span className="text-[8px] font-black bg-orange-100 text-orange-600 px-1.5 py-0.5 rounded uppercase tracking-tighter">
                {group.records.length} ROs
              </span>
            )}
          </div>
          {isOutside && (
            <span className="text-[8px] font-black uppercase tracking-[0.2em] bg-gray-100 text-gray-500 px-2 py-0.5 rounded-md border border-gray-200">Outside Customer</span>
          )}
        </div>
      </td>

      {/* Mobile Number */}
      <td className="px-8 py-5">
        <div className="text-[13px] font-bold text-gray-700 tracking-tight">{cust.mobileNumber}</div>
      </td>

      {/* Product & Model Dropdown */}
      <td className="px-8 py-5">
        <div className="flex flex-col gap-2">
          {group.records.length > 1 ? (
            <div className="relative group/select">
              <select 
                value={selectedIndex}
                onChange={(e) => setSelectedIndex(parseInt(e.target.value))}
                className="w-full bg-orange-50/50 border border-orange-100 rounded-md pl-3 pr-8 py-1.5 text-xs font-bold text-gray-800 focus:outline-none focus:border-[#D15616]/40 appearance-none cursor-pointer hover:bg-orange-50 transition-colors"
              >
                {group.records.map((record, idx) => (
                  <option key={record._id} value={idx}>
                    {record.productNameAndModel || 'Generic RO'}
                  </option>
                ))}
              </select>
              <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-orange-400">
                <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="3" fill="none">
                  <path d="M6 9l6 6 6-6"></path>
                </svg>
              </div>
            </div>
          ) : (
            <div className="font-bold text-gray-800 text-[13px] break-words whitespace-normal">
              {cust.productNameAndModel || 'Generic RO System'}
            </div>
          )}
          {isACMC && !isAcmcExpiredOrCompleted && (
            <div className="w-fit bg-emerald-600 text-white text-[7px] font-black px-1.5 py-0.5 rounded uppercase tracking-widest shadow-sm mt-1">
              ACMC ACTIVE
            </div>
          )}
          
        </div>
      </td>

      {/* Installation Date */}
      <td className="px-8 py-5">
        <div className="flex items-center gap-3">
          <div>
            <p className="text-[13px] font-bold text-gray-700 tracking-tight">
              {cust.dateOfInstallationOrService ? new Date(cust.dateOfInstallationOrService).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Pending'}
            </p>
          </div>
        </div>
      </td>

      {/* Next Service Due */}
      <td className="px-8 py-5">
        <div className="flex justify-center">
          {isOutside && !isACMC ? (
            <div className="flex flex-col items-center">
              <button 
                onClick={() => setDetailsModal({ isOpen: true, customer: cust })}
                className="px-3 py-1.5 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-md text-[9px] font-black uppercase tracking-widest hover:bg-emerald-600 hover:text-white transition-all shadow-sm flex items-center gap-1.5"
              >
                <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="3" fill="none"><path d="M12 5v14M5 12h14"></path></svg>
                Activate ACMC
              </button>
            </div>
          ) : !isAllDone ? (
            <div className="flex flex-col items-center">
              <button
                onClick={() => openServiceModal(cust._id, cust.userName, nextIdx, isACMC)}
                className={`cursor-pointer w-[150px] px-2 py-2 mb-1 rounded-lg border-2 flex items-center justify-between gap-1 text-[9px] font-black tracking-widest transition-all hover:-translate-y-0.5 active:scale-95 shadow-md hover:shadow-lg ${isPast
                  ? 'bg-red-500 border-red-600 text-white shadow-red-500/20'
                  : isACMC
                    ? 'bg-emerald-600 border-emerald-700 text-white shadow-emerald-600/20'
                    : 'bg-[#D15616] border-[#B84A12] text-white shadow-orange-900/20'
                  }`}
              >
                <span>{isACMC ? `ACMC Service ${nextIdx + 1}` : `Service ${nextIdx + 1}`}</span>
                <span className="bg-white/20 px-1.5 py-0.5 rounded text-[8px]">{isPast ? 'PENDING' : 'DUE'}</span>
              </button>
              <span className={`text-[10px] font-bold ${isPast ? 'text-red-500 animate-pulse' : 'text-gray-400'}`}>
                {serviceDate?.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <div className="flex items-center gap-1.5 px-3 py-1 bg-red-50 border border-red-100 rounded-full">
                <span className="h-1 w-1 rounded-full bg-red-500"></span>
                <span className="text-[9px] font-black text-red-600 uppercase tracking-widest">
                  {isACMC ? 'ACMC EXPIRED' : 'WARRANTY EXPIRED'}
                </span>
              </div>
              {expiryStatusText && (
                <span className="text-[10px] font-bold text-red-400">
                  {expiryStatusText}
                </span>
              )}
            </div>
          )}
        </div>
      </td>

      {/* Actions */}
      <td className="px-8 py-5 text-center">
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => setDetailsModal({ isOpen: true, customer: cust })}
            className="cursor-pointer h-8 w-8 rounded-md bg-[#D15616]/5 text-[#D15616] border border-[#D15616]/10 flex items-center justify-center hover:bg-[#D15616] hover:text-white transition-all duration-300 shadow-sm"
            title="View Full Profile"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="3" fill="none"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
          </button>
          <button
            onClick={() => setEditModal({ isOpen: true, customer: cust })}
            className="cursor-pointer h-8 w-8 rounded-md bg-blue-50 text-blue-500 border border-blue-100 flex items-center justify-center hover:bg-blue-500 hover:text-white transition-all duration-300 shadow-sm"
            title="Edit Customer Details"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="3" fill="none"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
          </button>
          <button
            onClick={() => handleDeleteClick(cust._id, cust.userName)}
            className="cursor-pointer h-8 w-8 rounded-md bg-red-50 text-red-500 border border-red-100 flex items-center justify-center hover:bg-red-500 hover:text-white transition-all duration-300 active:scale-95"
            title="Delete Record"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="3" fill="none"><path d="M3 6h18"></path><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
          </button>
          |
          <button
            onClick={() => setWhatsAppModal({ isOpen: true, customer: cust })}
            className="cursor-pointer h-8 w-8 rounded-md bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center hover:bg-emerald-600 hover:text-white transition-all duration-300 shadow-sm"
            title="Send WhatsApp Message"
          >
            <FaWhatsapp size={16} />
          </button>
        </div>
      </td>
    </tr>
  );
};

export default CustomerTable;
