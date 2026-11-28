import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

const RECURRING_FREQS = ['Weekly', 'Bi-Weekly', 'Monthly'];

const GUIDE_DATA = [
  {
    title: 'Zero-Based Budgeting',
    content: 'Every dollar in your Total Cash Pool should be assigned to an envelope or savings target.'
  },
  {
    title: 'Paycheck Routing & Unbound Items',
    content: "Route bills to specific paychecks in Manage. Any bill left on 'None' is tracked under Unbound Liabilities on your master ledger."
  },
  {
    title: 'Lock to Schedule & Auto-Advance',
    content: 'Turn on Lock to Schedule on recurring paychecks and bills to bind them to their cycle date. When the date passes, they roll forward cleanly to the current cycle and stay intact when you clear a finished cycle. Unlocked one-time items clear out automatically.'
  }
];

const makeId = () => Date.now() + Math.floor(Math.random() * 1000);

const safeReadJSON = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const safeWriteJSON = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.error(`Storage write failed for ${key}:`, err);
  }
};

const parseLocalYMD = (str) => {
  if (!str || typeof str !== 'string') return null;
  const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10) - 1;
  const d = parseInt(m[3], 10);
  const dt = new Date(y, mo, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;
  return dt;
};

const formatLocalYMD = (dt) => {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const getTodayYMD = () => formatLocalYMD(new Date());

const advanceDateOnce = (dateStr, freq, anchorDay = null) => {
  const base = parseLocalYMD(dateStr) || new Date();
  if (freq === 'Monthly') {
    const targetDay = anchorDay || base.getDate();
    const targetMonth = base.getMonth() + 1;
    const lastDay = new Date(base.getFullYear(), targetMonth + 1, 0).getDate();
    return formatLocalYMD(new Date(base.getFullYear(), targetMonth, Math.min(targetDay, lastDay)));
  }
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (freq === 'Weekly') next.setDate(next.getDate() + 7);
  else if (freq === 'Bi-Weekly') next.setDate(next.getDate() + 14);
  else next.setDate(next.getDate() + 30);
  return formatLocalYMD(next);
};

const advanceToCurrentCycle = (dateStr, freq, anchorDay, todayStr) => {
  if (!RECURRING_FREQS.includes(freq) || !parseLocalYMD(dateStr)) {
    return { nextDate: dateStr, didAdvance: false };
  }
  let curr = dateStr;
  let guard = 0;
  while (curr < todayStr && guard < 500) {
    curr = advanceDateOnce(curr, freq, anchorDay);
    guard += 1;
  }
  return { nextDate: curr, didAdvance: curr !== dateStr };
};

const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

export default function BudgetEngine() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('dashboard');
  const didAutoCheck = useRef(false);

  // --- STATE & LEGACY ARCHIVE RECOVERY ---
  const [incomes, setIncomes] = useState(() => {
    const data = safeReadJSON('tot_incomes', []);
    return Array.isArray(data) ? data : [];
  });
  const [bills, setBills] = useState(() => {
    const data = safeReadJSON('tot_bills', []);
    return Array.isArray(data) ? data : [];
  });
  const [quickSpends, setQuickSpends] = useState(() => {
    const data = safeReadJSON('tot_quickSpends', []);
    return Array.isArray(data) ? data : [];
  });
  const [archives, setArchives] = useState(() => {
    const primary = safeReadJSON('tot_budgetArchives', []);
    const alt1 = safeReadJSON('tot_archives', []);
    const alt2 = safeReadJSON('tot_history', []);
    const merged = [
      ...(Array.isArray(primary) ? primary : []),
      ...(Array.isArray(alt1) ? alt1 : []),
      ...(Array.isArray(alt2) ? alt2 : [])
    ];
    const seen = new Set();
    return merged.filter((item) => {
      if (!item || seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  });

  const [autoAdvanceNotes, setAutoAdvanceNotes] = useState([]);
  const [showIncomeModal, setShowIncomeModal] = useState(false);
  const [editingIncomeId, setEditingIncomeId] = useState(null);
  const [showBillModal, setShowBillModal] = useState(false);
  const [editingBillId, setEditingBillId] = useState(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [viewingArchive, setViewingArchive] = useState(null);
  const [openAccordion, setOpenAccordion] = useState(null);
  const [showEnvelopeLedger, setShowEnvelopeLedger] = useState(false);
  const [showQuickSpendAccordion, setShowQuickSpendAccordion] = useState(false);

  const [incName, setIncName] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incDate, setIncDate] = useState('');
  const [incFreq, setIncFreq] = useState('None');
  const [incLocked, setIncLocked] = useState(false);

  const [billName, setBillName] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [billDate, setBillDate] = useState('');
  const [billFreq, setBillFreq] = useState('None');
  const [billLinkedInc, setBillLinkedInc] = useState('None');
  const [billPhoto, setBillPhoto] = useState(null);
  const [billLocked, setBillLocked] = useState(false);

  const [quickDesc, setQuickDesc] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickLinkedInc, setQuickLinkedInc] = useState('None');

  // --- ISOLATED STORAGE SAVERS ---
  useEffect(() => { safeWriteJSON('tot_incomes', incomes); }, [incomes]);
  useEffect(() => { safeWriteJSON('tot_bills', bills); }, [bills]);
  useEffect(() => { safeWriteJSON('tot_quickSpends', quickSpends); }, [quickSpends]);
  useEffect(() => { safeWriteJSON('tot_budgetArchives', archives); }, [archives]);

  // --- DATE-LOCKED AUTO-ADVANCE ON OPEN ---
  useEffect(() => {
    if (didAutoCheck.current) return;
    didAutoCheck.current = true;

    const today = getTodayYMD();
    const rolledNotes = [];
    let incChanged = false;
    let billChanged = false;

    const updatedIncomes = incomes.map((inc) => {
      if (!inc.isLocked || !inc.date || !RECURRING_FREQS.includes(inc.frequency)) return inc;
      const anchor = inc.anchorDay || parseLocalYMD(inc.date)?.getDate() || null;
      const { nextDate, didAdvance } = advanceToCurrentCycle(inc.date, inc.frequency, anchor, today);
      if (!didAdvance) return inc;
      incChanged = true;
      rolledNotes.push(`${inc.name} → ${nextDate}`);
      return { ...inc, date: nextDate, anchorDay: anchor };
    });

    const updatedBills = bills.map((bill) => {
      if (!bill.isLocked || !bill.dueDate || !RECURRING_FREQS.includes(bill.frequency)) return bill;
      const anchor = bill.anchorDay || parseLocalYMD(bill.dueDate)?.getDate() || null;
      const { nextDate, didAdvance } = advanceToCurrentCycle(bill.dueDate, bill.frequency, anchor, today);
      if (!didAdvance) return bill;
      billChanged = true;
      rolledNotes.push(`${bill.name} → ${nextDate}`);
      return { ...bill, dueDate: nextDate, anchorDay: anchor, isPaid: false, datePaid: null };
    });

    if (incChanged) setIncomes(updatedIncomes);
    if (billChanged) setBills(updatedBills);
    if (rolledNotes.length > 0) setAutoAdvanceNotes(rolledNotes);
  }, []);

  // --- DASHBOARD CALCULATIONS ---
  const todayStr = getTodayYMD();
  const totalPool = incomes.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const totalBills = bills.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const totalLiability = bills.filter((b) => !b.isPaid).reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const usedPocketCash = quickSpends.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const usedCash = totalBills + usedPocketCash;
  const availableCash = totalPool - usedCash;
  const unlockedCount = incomes.filter((i) => !i.isLocked).length + bills.filter((b) => !b.isLocked).length;

  const toggleAccordion = (index) => setOpenAccordion(openAccordion === index ? null : index);

  // --- INCOME HANDLERS ---
  const openNewIncomeModal = () => {
    setEditingIncomeId(null);
    setIncName('');
    setIncAmount('');
    setIncDate('');
    setIncFreq('None');
    setIncLocked(false);
    setShowIncomeModal(true);
  };

  const openEditIncomeModal = (inc) => {
    setEditingIncomeId(inc.id);
    setIncName(inc.name || '');
    setIncAmount(String(inc.amount ?? ''));
    setIncDate(inc.date || '');
    setIncFreq(inc.frequency || 'None');
    setIncLocked(Boolean(inc.isLocked));
    setShowIncomeModal(true);
  };

  const toggleIncLock = (checked) => {
    setIncLocked(checked);
    if (checked) {
      if (!RECURRING_FREQS.includes(incFreq)) setIncFreq('Monthly');
      if (!incDate) setIncDate(getTodayYMD());
    }
  };

  const saveIncome = () => {
    const amt = parseFloat(incAmount);
    if (!incName.trim() || Number.isNaN(amt) || amt < 0) {
      return alert('Name and valid Amount are required.');
    }
    if (incLocked && (!incDate || !RECURRING_FREQS.includes(incFreq))) {
      return alert('Locked paychecks require a Date and a recurring Cycle (Weekly, Bi-Weekly, or Monthly).');
    }
    const anchorDay = incDate ? (parseLocalYMD(incDate)?.getDate() || null) : null;

    if (editingIncomeId !== null) {
      setIncomes((prev) =>
        prev.map((i) =>
          i.id === editingIncomeId
            ? { ...i, name: incName.trim(), amount: amt, date: incDate, frequency: incFreq, isLocked: incLocked, anchorDay }
            : i
        )
      );
    } else {
      setIncomes((prev) => [
        ...prev,
        { id: makeId(), name: incName.trim(), amount: amt, date: incDate, frequency: incFreq, isLocked: incLocked, anchorDay, isSynced: false }
      ]);
    }
    setShowIncomeModal(false);
    setEditingIncomeId(null);
  };

  const advanceIncome = (inc) => {
    const anchor = inc.anchorDay || parseLocalYMD(inc.date)?.getDate() || null;
    const nextDate = advanceDateOnce(inc.date, inc.frequency, anchor);
    setIncomes((prev) => prev.map((i) => (i.id === inc.id ? { ...i, date: nextDate, anchorDay: anchor } : i)));
  };

  // --- BILL HANDLERS ---
  const openNewBillModal = () => {
    setEditingBillId(null);
    setBillName('');
    setBillAmount('');
    setBillDate('');
    setBillFreq('None');
    setBillLinkedInc('None');
    setBillPhoto(null);
    setBillLocked(false);
    setShowBillModal(true);
  };

  const openEditBillModal = (bill) => {
    setEditingBillId(bill.id);
    setBillName(bill.name || '');
    setBillAmount(String(bill.amount ?? ''));
    setBillDate(bill.dueDate || '');
    setBillFreq(bill.frequency || 'None');
    setBillLinkedInc(bill.linkedIncomeId || 'None');
    setBillPhoto(bill.photo || null);
    setBillLocked(Boolean(bill.isLocked));
    setShowBillModal(true);
  };

  const toggleBillLock = (checked) => {
    setBillLocked(checked);
    if (checked) {
      if (!RECURRING_FREQS.includes(billFreq)) setBillFreq('Monthly');
      if (!billDate) setBillDate(getTodayYMD());
    }
  };

  const handlePhotoCapture = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 500;
        const scale = img.width > MAX_WIDTH ? MAX_WIDTH / img.width : 1;
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setBillPhoto(canvas.toDataURL('image/jpeg', 0.5));
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  const saveBill = () => {
    const amt = parseFloat(billAmount);
    if (!billName.trim() || Number.isNaN(amt) || amt < 0) {
      return alert('Name and valid Amount are required.');
    }
    if (billLocked && (!billDate || !RECURRING_FREQS.includes(billFreq))) {
      return alert('Locked bills require a Due Date and a recurring Cycle (Weekly, Bi-Weekly, or Monthly).');
    }
    const anchorDay = billDate ? (parseLocalYMD(billDate)?.getDate() || null) : null;

    if (editingBillId !== null) {
      setBills((prev) =>
        prev.map((b) =>
          b.id === editingBillId
            ? { ...b, name: billName.trim(), amount: amt, dueDate: billDate, frequency: billFreq, linkedIncomeId: billLinkedInc, photo: billPhoto, isLocked: billLocked, anchorDay }
            : b
        )
      );
    } else {
      setBills((prev) => [
        ...prev,
        { id: makeId(), name: billName.trim(), amount: amt, dueDate: billDate, frequency: billFreq, linkedIncomeId: billLinkedInc, isPaid: false, datePaid: null, photo: billPhoto, isLocked: billLocked, anchorDay, isSynced: false }
      ]);
    }
    setShowBillModal(false);
    setEditingBillId(null);
  };

  const togglePaidStatus = (id) => {
    setBills((prev) =>
      prev.map((b) =>
        b.id === id
          ? { ...b, isPaid: !b.isPaid, datePaid: !b.isPaid ? new Date().toLocaleDateString() : null }
          : b
      )
    );
  };

  const payAndAdvanceBill = (bill) => {
    const anchor = bill.anchorDay || parseLocalYMD(bill.dueDate)?.getDate() || null;
    const nextDate = advanceDateOnce(bill.dueDate, bill.frequency, anchor);
    setBills((prev) =>
      prev.map((b) =>
        b.id === bill.id
          ? { ...b, dueDate: nextDate, anchorDay: anchor, isPaid: false, datePaid: null, lastPaidDate: new Date().toLocaleDateString() }
          : b
      )
    );
  };

  // --- QUICK SPEND, DELETE & CLEAR HANDLERS ---
  const addQuickSpend = (presetAmt = null, presetDesc = null) => {
    const amt = presetAmt !== null ? parseFloat(presetAmt) : parseFloat(quickAmount);
    const desc = presetDesc !== null ? presetDesc : quickDesc.trim();
    if (!amt || Number.isNaN(amt) || amt <= 0) return alert('Enter a valid amount.');
    if (!desc) return alert('Enter an item note (e.g., Gas, Drink).');

    setQuickSpends((prev) => [
      {
        id: makeId(),
        name: desc,
        amount: amt,
        date: new Date().toLocaleDateString(),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        linkedIncomeId: quickLinkedInc
      },
      ...prev
    ]);
    setQuickDesc('');
    setQuickAmount('');
  };

  const deleteItem = (id, type, name) => {
    if (!window.confirm(`Delete ${type} "${name}"?`)) return;
    if (type === 'income') {
      setIncomes((prev) => prev.filter((i) => i.id !== id));
      setBills((prev) => prev.map((b) => (String(b.linkedIncomeId) === String(id) ? { ...b, linkedIncomeId: 'None' } : b)));
      setQuickSpends((prev) => prev.map((s) => (String(s.linkedIncomeId) === String(id) ? { ...s, linkedIncomeId: 'None' } : s)));
      if (String(quickLinkedInc) === String(id)) setQuickLinkedInc('None');
    } else {
      setBills((prev) => prev.filter((b) => b.id !== id));
    }
  };

  const deleteQuickSpend = (id, name) => {
    if (!window.confirm(`Remove "${name}" from Pocket Cash?`)) return;
    setQuickSpends((prev) => prev.filter((item) => item.id !== id));
  };

  const deleteArchive = (id, dateLabel) => {
    if (!window.confirm(`Delete archived snapshot from ${dateLabel}? This cannot be undone.`)) return;
    setArchives((prev) => prev.filter((a) => a.id !== id));
  };

  const clearUnlockedItems = () => {
    if (unlockedCount === 0) return alert('No unlocked one-time bills or paychecks to clear.');
    if (!window.confirm(`Clear ${unlockedCount} unlocked one-time item(s)? Locked schedule items will stay.`)) return;
    const keptIncomes = incomes.filter((i) => i.isLocked);
    const keptIds = new Set(keptIncomes.map((i) => String(i.id)));
    setIncomes(keptIncomes);
    setBills((prev) =>
      prev
        .filter((b) => b.isLocked)
        .map((b) => (keptIds.has(String(b.linkedIncomeId)) ? b : { ...b, linkedIncomeId: 'None' }))
    );
    setQuickSpends((prev) => prev.map((s) => (keptIds.has(String(s.linkedIncomeId)) ? s : { ...s, linkedIncomeId: 'None' })));
    if (quickLinkedInc !== 'None' && !keptIds.has(String(quickLinkedInc))) setQuickLinkedInc('None');
  };

  const archiveBudget = () => {
    if (totalPool === 0 && usedCash === 0 && incomes.length === 0 && bills.length === 0) {
      return alert('Nothing to archive.');
    }
    if (!window.confirm('Create a historical snapshot of this ledger?')) return;

    const now = new Date();
    const stamp = `${now.toLocaleDateString()} (${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
    const snapshot = {
      id: makeId(),
      date: stamp,
      totalPool,
      totalLiability,
      totalBills,
      usedPocketCash,
      usedCash,
      availableCash,
      unassignedCash: availableCash,
      incomes: [...incomes],
      bills: [...bills],
      quickSpends: [...quickSpends]
    };
    setArchives((prev) => [snapshot, ...prev]);

    const resetPrompt =
      'Snapshot saved! Clear Quick Pocket Cash & unlocked one-time bills/paychecks for the new cycle? (Locked schedule items stay and locked bills reset to unpaid)';
    if (window.confirm(resetPrompt)) {
      const keptIncomes = incomes.filter((i) => i.isLocked);
      const keptIds = new Set(keptIncomes.map((i) => String(i.id)));
      setQuickSpends([]);
      setIncomes(keptIncomes);
      setBills((prev) =>
        prev
          .filter((b) => b.isLocked)
          .map((b) => ({
            ...b,
            isPaid: false,
            datePaid: null,
            linkedIncomeId: keptIds.has(String(b.linkedIncomeId)) ? b.linkedIncomeId : 'None'
          }))
      );
      if (quickLinkedInc !== 'None' && !keptIds.has(String(quickLinkedInc))) setQuickLinkedInc('None');
    }
  };

  // --- CSV EXPORT ---
  const getCSVString = () => {
    let csv = 'Category,Item Name,Amount,Date/Due,Cycle,Schedule Lock,Routed Envelope,Status,Date Paid\n';
    incomes.forEach((i) => {
      csv += [
        csvEscape('INCOME'), csvEscape(i.name), csvEscape(`$${(Number(i.amount) || 0).toFixed(2)}`),
        csvEscape(i.date || 'N/A'), csvEscape(i.frequency || 'None'), csvEscape(i.isLocked ? 'LOCKED' : 'ONE-TIME'),
        csvEscape('Self'), csvEscape('CREDIT'), csvEscape('N/A')
      ].join(',') + '\n';
    });
    bills.forEach((b) => {
      const linkedName = incomes.find((inc) => String(inc.id) === String(b.linkedIncomeId))?.name || 'Unbound (General Pool)';
      csv += [
        csvEscape('BILL'), csvEscape(b.name), csvEscape(`-$${(Number(b.amount) || 0).toFixed(2)}`),
        csvEscape(b.dueDate || 'N/A'), csvEscape(b.frequency || 'None'), csvEscape(b.isLocked ? 'LOCKED' : 'ONE-TIME'),
        csvEscape(linkedName), csvEscape(b.isPaid ? 'PAID' : 'LIABILITY'), csvEscape(b.datePaid || 'N/A')
      ].join(',') + '\n';
    });
    quickSpends.forEach((s) => {
      const linkedName = incomes.find((inc) => String(inc.id) === String(s.linkedIncomeId))?.name || 'Unbound (General Pool)';
      csv += [
        csvEscape('POCKET CASH'), csvEscape(s.name), csvEscape(`-$${(Number(s.amount) || 0).toFixed(2)}`),
        csvEscape(`${s.date} ${s.time}`), csvEscape('One-Time'), csvEscape('ONE-TIME'),
        csvEscape(linkedName), csvEscape('SPENT'), csvEscape(s.date)
      ].join(',') + '\n';
    });
    csv += `\n"SUMMARY","Total Cash Pool","$${totalPool.toFixed(2)}","Total Liability","$${totalLiability.toFixed(2)}","Used Pocket Cash","$${usedPocketCash.toFixed(2)}","",""\n`;
    csv += `"SUMMARY","Total Used Cash (Combined)","$${usedCash.toFixed(2)}","Net Available","$${availableCash.toFixed(2)}","","","",""\n`;
    return csv;
  };

  const downloadCSVFile = () => {
    const blob = new Blob([getCSVString()], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `cashflow_ledger_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  const shareCSV = async () => {
    try {
      const file = new File([getCSVString()], `cashflow_ledger_${Date.now()}.csv`, { type: 'text/csv' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Cashflow Ledger', text: 'Attached is your Cashflow CSV Ledger' });
      } else {
        window.open(`mailto:?subject=Cashflow Ledger&body=${encodeURIComponent(getCSVString())}`);
      }
    } catch (err) {
      console.error('Share failed', err);
    }
  };

  const copyCSVToClipboard = () => {
    navigator.clipboard.writeText(getCSVString());
    alert('Ledger CSV copied to clipboard.');
  };

  // --- SHARED STYLES & LEDGER RENDERER ---
  const cardStyle = { background: 'rgba(17, 17, 17, 0.95)', borderRadius: '12px', border: '1px solid #222', padding: '15px', marginBottom: '15px' };
  const inputStyle = { background: '#000', color: '#fff', border: '1px solid #333', padding: '11px', borderRadius: '6px', width: '100%', fontSize: '0.95rem', boxSizing: 'border-box', marginBottom: '12px' };
  const btnStyle = (bg, color) => ({ background: bg, color, border: 'none', padding: '12px', borderRadius: '8px', fontWeight: 'bold', width: '100%', fontSize: '0.95rem' });

  const renderProfessionalLedger = (incList, billList, spendList, titleLabel, subtitleDate) => {
    const grossPool = incList.reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
    const allBillTotal = billList.reduce((acc, b) => acc + (Number(b.amount) || 0), 0);
    const unpaidLiab = billList.filter((b) => !b.isPaid).reduce((acc, b) => acc + (Number(b.amount) || 0), 0);
    const pocketTotal = spendList.reduce((acc, s) => acc + (Number(s.amount) || 0), 0);
    const combinedUsed = allBillTotal + pocketTotal;
    const netAvail = grossPool - combinedUsed;

    const unroutedBills = billList.filter((b) => !incList.some((inc) => String(inc.id) === String(b.linkedIncomeId)));
    const unroutedSpends = spendList.filter((s) => !incList.some((inc) => String(inc.id) === String(s.linkedIncomeId)));
    const unroutedSum = unroutedBills.reduce((acc, b) => acc + (Number(b.amount) || 0), 0) + unroutedSpends.reduce((acc, s) => acc + (Number(s.amount) || 0), 0);

    return (
      <div style={{ background: '#09090b', border: '1px solid #333', borderRadius: '12px', padding: '16px', marginBottom: '20px', fontFamily: 'monospace' }}>
        <div style={{ borderBottom: '2px solid #3b82f6', paddingBottom: '10px', marginBottom: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ color: '#3b82f6', fontWeight: 'bold', fontSize: '1.05em', letterSpacing: '1px', textTransform: 'uppercase' }}>{titleLabel}</div>
            <div style={{ color: '#888', fontSize: '0.8em' }}>Statement Date: {subtitleDate}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ color: '#888', fontSize: '0.75em', textTransform: 'uppercase' }}>Net Available</div>
            <div style={{ color: netAvail < 0 ? '#ef4444' : '#10b981', fontWeight: 'bold', fontSize: '1.15em' }}>${netAvail.toFixed(2)}</div>
          </div>
        </div>

        <div style={{ color: '#a855f7', fontSize: '0.8em', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '8px' }}>
          I. Income Envelopes &amp; Routed Debits
        </div>
        {incList.length === 0 ? (
          <div style={{ color: '#666', fontStyle: 'italic', padding: '10px', background: '#111', borderRadius: '6px', marginBottom: '15px' }}>No income envelopes recorded.</div>
        ) : (
          incList.map((inc) => {
            const envBills = billList.filter((b) => String(b.linkedIncomeId) === String(inc.id));
            const envSpends = spendList.filter((s) => String(s.linkedIncomeId) === String(inc.id));
            const envUsed = envBills.reduce((acc, b) => acc + (Number(b.amount) || 0), 0) + envSpends.reduce((acc, s) => acc + (Number(s.amount) || 0), 0);
            const envRem = (Number(inc.amount) || 0) - envUsed;
            return (
              <div key={inc.id} style={{ background: '#121215', border: '1px solid #27272a', borderRadius: '8px', padding: '12px', marginBottom: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #27272a', paddingBottom: '6px', marginBottom: '8px' }}>
                  <div>
                    <span style={{ color: '#10b981', fontWeight: 'bold', fontSize: '1em' }}>{inc.name}</span>
                    <span style={{ color: '#888', fontSize: '0.8em', marginLeft: '6px' }}>({inc.date || 'No Date'})</span>
                  </div>
                  <span style={{ color: '#fff', fontWeight: 'bold' }}>+${(Number(inc.amount) || 0).toFixed(2)}</span>
                </div>
                {envBills.length === 0 && envSpends.length === 0 ? (
                  <div style={{ color: '#555', fontSize: '0.8em', padding: '4px 0' }}>No bills or pocket spends routed to this envelope.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px' }}>
                    {envBills.map((b) => (
                      <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85em', borderLeft: `3px solid ${b.isPaid ? '#10b981' : '#ef4444'}`, paddingLeft: '8px', color: '#d4d4d8' }}>
                        <span>[BILL] {b.name} <span style={{ color: b.isPaid ? '#10b981' : '#f59e0b', fontSize: '0.85em' }}>({b.isPaid ? 'PAID' : 'UNPAID'})</span></span>
                        <span style={{ color: '#ef4444', fontWeight: 'bold' }}>-${(Number(b.amount) || 0).toFixed(2)}</span>
                      </div>
                    ))}
                    {envSpends.map((s) => (
                      <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85em', borderLeft: '3px solid #f59e0b', paddingLeft: '8px', color: '#d4d4d8' }}>
                        <span>[POCKET] {s.name} <span style={{ color: '#71717a', fontSize: '0.85em' }}>({s.time || s.date})</span></span>
                        <span style={{ color: '#f59e0b', fontWeight: 'bold' }}>-${(Number(s.amount) || 0).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #333', paddingTop: '6px', fontSize: '0.85em', fontWeight: 'bold' }}>
                  <span style={{ color: '#a1a1aa' }}>Envelope Remaining:</span>
                  <span style={{ color: envRem < 0 ? '#ef4444' : '#38bdf8' }}>${envRem.toFixed(2)}</span>
                </div>
              </div>
            );
          })
        )}

        <div style={{ color: '#ef4444', fontSize: '0.8em', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', marginTop: '16px', marginBottom: '8px' }}>
          II. Unbound Bills &amp; General Pool Debits
        </div>
        <div style={{ background: '#121215', border: '1px solid #3f1d1d', borderRadius: '8px', padding: '12px', marginBottom: '16px' }}>
          {unroutedBills.length === 0 && unroutedSpends.length === 0 ? (
            <div style={{ color: '#666', fontSize: '0.85em', fontStyle: 'italic' }}>No unbound bills or general pool pocket spends.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {unroutedBills.map((b) => (
                <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85em', borderLeft: '3px solid #ef4444', paddingLeft: '8px', color: '#e4e4e7' }}>
                  <span>[UNBOUND BILL] {b.name} <span style={{ color: b.isPaid ? '#10b981' : '#ef4444', fontSize: '0.85em' }}>({b.isPaid ? 'PAID' : 'LIABILITY'})</span></span>
                  <span style={{ color: '#ef4444', fontWeight: 'bold' }}>-${(Number(b.amount) || 0).toFixed(2)}</span>
                </div>
              ))}
              {unroutedSpends.map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85em', borderLeft: '3px solid #f59e0b', paddingLeft: '8px', color: '#e4e4e7' }}>
                  <span>[UNBOUND POCKET] {s.name} <span style={{ color: '#71717a', fontSize: '0.85em' }}>({s.time || s.date})</span></span>
                  <span style={{ color: '#f59e0b', fontWeight: 'bold' }}>-${(Number(s.amount) || 0).toFixed(2)}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #3f1d1d', paddingTop: '6px', marginTop: '4px', fontSize: '0.85em', fontWeight: 'bold' }}>
                <span style={{ color: '#fca5a5' }}>Total Unbound Debits:</span>
                <span style={{ color: '#ef4444' }}>-${unroutedSum.toFixed(2)}</span>
              </div>
            </div>
          )}
        </div>

        <div style={{ color: '#10b981', fontSize: '0.8em', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '8px' }}>
          III. Master Ledger Reconciliation
        </div>
        <div style={{ background: '#141418', border: '1px solid #2e2e36', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.9em' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#a1a1aa' }}>Gross Cash Pool:</span><span style={{ color: '#10b981', fontWeight: 'bold' }}>+${grossPool.toFixed(2)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#a1a1aa' }}>Unpaid Bill Liability:</span><span style={{ color: '#ef4444', fontWeight: 'bold' }}>-${unpaidLiab.toFixed(2)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#a1a1aa' }}>Total Bills (Paid &amp; Unpaid):</span><span style={{ color: '#ef4444', fontWeight: 'bold' }}>-${allBillTotal.toFixed(2)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span style={{ color: '#a1a1aa' }}>Used Pocket Cash:</span><span style={{ color: '#f59e0b', fontWeight: 'bold' }}>-${pocketTotal.toFixed(2)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #2e2e36', paddingTop: '6px' }}><span style={{ color: '#fbbf24', fontWeight: 'bold' }}>Total Used Cash (All Combined):</span><span style={{ color: '#fbbf24', fontWeight: 'bold' }}>-${combinedUsed.toFixed(2)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #3b82f6', paddingTop: '8px', marginTop: '2px', fontSize: '1.05em' }}>
            <span style={{ color: '#fff', fontWeight: 'bold' }}>NET AVAILABLE CASH:</span>
            <span style={{ color: netAvail < 0 ? '#ef4444' : '#10b981', fontWeight: 'bold' }}>${netAvail.toFixed(2)}</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="view-wrapper" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', color: '#fff' }}>
      <header style={{ borderBottom: '1px solid #222', padding: '14px 68px 14px 15px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(0,0,0,0.85)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <button onClick={() => navigate(-1)} style={{ background: '#222', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '6px', fontWeight: 'bold', flexShrink: 0 }}>
            ← Hub
          </button>
          <h2 style={{ margin: 0, color: '#10b981', fontSize: '1.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Cashflow Engine
          </h2>
        </div>
      </header>

      <div style={{ display: 'flex', padding: '12px 15px', gap: '6px', background: 'rgba(0,0,0,0.6)' }}>
        {[
          { id: 'dashboard', label: 'Dashboard', bg: '#22d3ee', fg: '#000' },
          { id: 'Ledger', label: 'Manage', bg: '#a855f7', fg: '#fff' },
          { id: 'history', label: 'Archive', bg: '#f59e0b', fg: '#000' },
          { id: 'guides', label: 'Guides', bg: '#10b981', fg: '#000' }
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                flex: 1, minWidth: 0, padding: '10px 4px', borderRadius: '8px', border: 'none', fontWeight: 'bold',
                fontSize: '0.84rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                background: active ? tab.bg : '#222', color: active ? tab.fg : '#888'
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div style={{ padding: '0 15px 100px 15px', overflowY: 'auto' }}>
        {autoAdvanceNotes.length > 0 && (
          <div style={{ background: 'rgba(16, 185, 129, 0.14)', border: '1px solid #10b981', borderRadius: '10px', padding: '10px 12px', marginTop: '10px', marginBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
            <div style={{ fontSize: '0.83rem', color: '#d1fae5', lineHeight: '1.4' }}>
              <strong style={{ color: '#10b981', display: 'block', marginBottom: '2px' }}>
                Auto-Advanced {autoAdvanceNotes.length} Locked Item{autoAdvanceNotes.length > 1 ? 's' : ''}:
              </strong>
              {autoAdvanceNotes.join(' · ')}
            </div>
            <button onClick={() => setAutoAdvanceNotes([])} style={{ background: 'transparent', border: 'none', color: '#10b981', fontWeight: 'bold', fontSize: '1.1rem', padding: '0 4px', flexShrink: 0 }}>
              ×
            </button>
          </div>
        )}

        {activeTab === 'dashboard' && (
          <>
            <div style={{ ...cardStyle, textAlign: 'center', borderTop: '4px solid #a855f7', marginTop: '10px' }}>
              <div style={{ color: '#a855f7', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '6px' }}>Total Cash Pool</div>
              <div style={{ color: '#10b981', fontSize: '1.8em', fontWeight: 'bold' }}>${totalPool.toFixed(2)}</div>
            </div>

            <div style={{ display: 'flex', gap: '12px', marginBottom: '15px' }}>
              <div style={{ flex: 1, ...cardStyle, textAlign: 'center', borderTop: '4px solid #ef4444', margin: 0 }}>
                <div style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '0.8em', textTransform: 'uppercase', marginBottom: '6px' }}>Total Liability</div>
                <div style={{ color: totalLiability > 0 ? '#ef4444' : '#10b981', fontSize: '1.35em', fontWeight: 'bold' }}>${totalLiability.toFixed(2)}</div>
              </div>
              <div style={{ flex: 1, ...cardStyle, textAlign: 'center', borderTop: '4px solid #ec4899', margin: 0 }}>
                <div style={{ color: '#ec4899', fontWeight: 'bold', fontSize: '0.8em', textTransform: 'uppercase', marginBottom: '6px' }}>Used Pocket Cash</div>
                <div style={{ color: '#10b981', fontSize: '1.35em', fontWeight: 'bold' }}>${usedPocketCash.toFixed(2)}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px', marginBottom: '20px' }}>
              <div style={{ flex: 1, ...cardStyle, textAlign: 'center', borderTop: '4px solid #f59e0b', margin: 0 }}>
                <div style={{ color: '#f59e0b', fontWeight: 'bold', fontSize: '0.8em', textTransform: 'uppercase', marginBottom: '6px' }}>Used Cash (All)</div>
                <div style={{ color: '#10b981', fontSize: '1.35em', fontWeight: 'bold' }}>${usedCash.toFixed(2)}</div>
              </div>
              <div style={{ flex: 1, ...cardStyle, textAlign: 'center', borderTop: '4px solid #10b981', margin: 0 }}>
                <div style={{ color: '#10b981', fontWeight: 'bold', fontSize: '0.8em', textTransform: 'uppercase', marginBottom: '6px' }}>Available</div>
                <div style={{ color: availableCash < 0 ? '#ef4444' : '#10b981', fontSize: '1.35em', fontWeight: 'bold' }}>${availableCash.toFixed(2)}</div>
              </div>
            </div>

            <button
              onClick={() => setShowEnvelopeLedger(!showEnvelopeLedger)}
              style={{ ...btnStyle(showEnvelopeLedger ? '#27272a' : '#3b82f6', '#fff'), marginBottom: '12px', border: showEnvelopeLedger ? '1px solid #444' : 'none' }}
            >
              {showEnvelopeLedger ? 'Hide Envelope Ledger' : 'Preview Envelope Ledger'}
            </button>

            {showEnvelopeLedger && renderProfessionalLedger(incomes, bills, quickSpends, 'Master Cashflow Ledger', new Date().toLocaleDateString())}

            <button
              onClick={() => setShowQuickSpendAccordion(!showQuickSpendAccordion)}
              style={{ ...btnStyle('rgba(17,17,17,0.9)', '#f59e0b'), border: '1px dashed #f59e0b', marginBottom: '15px' }}
            >
              ⚡ {showQuickSpendAccordion ? 'Hide Pocket Cash Log' : `Quick Pocket Cash ($${usedPocketCash.toFixed(2)})`}
            </button>

            {showQuickSpendAccordion && (
              <div style={{ ...cardStyle, border: '1px solid #f59e0b' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ color: '#f59e0b', fontWeight: 'bold', fontSize: '0.9em', textTransform: 'uppercase' }}>Log Pocket Cash Spend</span>
                  <span style={{ color: '#ec4899', fontWeight: 'bold', fontSize: '0.95em' }}>Pocket Total: -${usedPocketCash.toFixed(2)}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                  <input type="text" placeholder="Item (Energy Drink, Gas)" value={quickDesc} onChange={(e) => setQuickDesc(e.target.value)} style={{ ...inputStyle, flex: 2, marginBottom: 0, padding: '10px', fontSize: '0.9em' }} />
                  <input type="number" inputMode="decimal" placeholder="$" value={quickAmount} onChange={(e) => setQuickAmount(e.target.value)} style={{ ...inputStyle, flex: 1, marginBottom: 0, padding: '10px', fontSize: '0.9em' }} />
                  <button onClick={() => addQuickSpend()} style={{ ...btnStyle('#f59e0b', '#000'), width: 'auto', padding: '10px 16px', fontSize: '0.9em', flexShrink: 0 }}>Add</button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                  <span style={{ color: '#888', fontSize: '0.75em' }}>Deduct From:</span>
                  <select value={quickLinkedInc} onChange={(e) => setQuickLinkedInc(e.target.value)} style={{ background: '#000', color: '#10b981', border: '1px solid #333', borderRadius: '4px', padding: '6px 8px', fontSize: '0.85em', flex: 1 }}>
                    <option value="None">Unbound (General Cash Pool)</option>
                    {incomes.map((inc) => (
                      <option key={inc.id} value={inc.id}>{inc.name} (${(Number(inc.amount) || 0).toFixed(2)})</option>
                    ))}
                  </select>
                </div>
                <div style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
                  <button onClick={() => addQuickSpend(5, 'Energy Drink')} style={{ flex: 1, background: '#222', border: '1px solid #444', color: '#ccc', borderRadius: '4px', padding: '6px', fontSize: '0.75em', fontWeight: 'bold' }}>+$5 Drink</button>
                  <button onClick={() => addQuickSpend(10, 'Food / Snack')} style={{ flex: 1, background: '#222', border: '1px solid #444', color: '#ccc', borderRadius: '4px', padding: '6px', fontSize: '0.75em', fontWeight: 'bold' }}>+$10 Food</button>
                  <button onClick={() => addQuickSpend(25, 'Gas')} style={{ flex: 1, background: '#222', border: '1px solid #444', color: '#ccc', borderRadius: '4px', padding: '6px', fontSize: '0.75em', fontWeight: 'bold' }}>+$25 Gas</button>
                </div>
                {quickSpends.length > 0 && (
                  <div style={{ maxHeight: '160px', overflowY: 'auto', borderTop: '1px dashed #333', paddingTop: '8px' }}>
                    {quickSpends.map((spend) => (
                      <div key={spend.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid #1a1a1a', fontSize: '0.85em' }}>
                        <div>
                          <span style={{ color: '#fff', fontWeight: 'bold' }}>{spend.name}</span>
                          <span style={{ color: '#666', fontSize: '0.8em', marginLeft: '6px' }}>({spend.time})</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: '#f59e0b', fontWeight: 'bold' }}>-${(Number(spend.amount) || 0).toFixed(2)}</span>
                          <button onClick={() => deleteQuickSpend(spend.id, spend.name)} style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: '1.1em', fontWeight: 'bold', padding: '0 4px' }}>×</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'Ledger' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '14px 0 12px 0' }}>
              <h3 style={{ color: '#10b981', textTransform: 'uppercase', margin: 0 }}>Manage Income</h3>
              {unlockedCount > 0 && (
                <button
                  onClick={clearUnlockedItems}
                  style={{ background: 'rgba(239,68,68,0.12)', color: '#fca5a5', border: '1px solid #ef4444', borderRadius: '6px', padding: '5px 10px', fontSize: '0.76rem', fontWeight: 'bold' }}
                >
                  Clear Unlocked ({unlockedCount})
                </button>
              )}
            </div>

            {incomes.length === 0 ? (
              <p style={{ color: '#888', textAlign: 'center', fontStyle: 'italic' }}>No income sources added.</p>
            ) : (
              incomes.map((inc) => {
                const isToday = inc.date === todayStr;
                return (
                  <div key={inc.id} style={{ ...cardStyle, borderLeft: `4px solid ${inc.isLocked ? '#a855f7' : '#10b981'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ color: '#10b981', fontWeight: 'bold', fontSize: '1.1em' }}>{inc.name}</span>
                        <span style={{ color: '#888', marginLeft: '6px', fontSize: '0.88em' }}>({inc.date || 'No Date'})</span>
                      </div>
                      <div style={{ color: '#10b981', fontWeight: 'bold', fontSize: '1.1em', flexShrink: 0 }}>${(Number(inc.amount) || 0).toFixed(2)}</div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '12px', fontSize: '0.78rem' }}>
                      <span style={{ background: inc.isLocked ? 'rgba(168,85,247,0.18)' : 'rgba(148,163,184,0.14)', color: inc.isLocked ? '#d8b4fe' : '#94a3b8', padding: '2px 7px', borderRadius: '4px', fontWeight: 'bold' }}>
                        {inc.isLocked ? 'LOCKED · AUTO' : 'ONE-TIME'}
                      </span>
                      <span style={{ color: '#aaa' }}>Cycle: {inc.frequency || 'None'}</span>
                      {isToday && (
                        <span style={{ background: 'rgba(245,158,11,0.2)', color: '#fbbf24', padding: '2px 7px', borderRadius: '4px', fontWeight: 'bold' }}>PAYDAY TODAY</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button onClick={() => openEditIncomeModal(inc)} style={{ flex: 1, background: '#222', color: '#e2e8f0', border: '1px solid #444', padding: '8px 10px', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.86rem' }}>
                        Edit
                      </button>
                      <button onClick={() => advanceIncome(inc)} style={{ flex: 1, background: '#3b82f6', color: '#fff', border: 'none', padding: '8px 10px', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.86rem' }}>
                        Advance 📅
                      </button>
                      <button onClick={() => deleteItem(inc.id, 'income', inc.name)} style={{ background: '#222', color: '#ef4444', border: '1px solid #333', padding: '8px 12px', borderRadius: '8px', fontWeight: 'bold' }}>
                        🗑
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            <h3 style={{ color: '#10b981', textAlign: 'center', textTransform: 'uppercase', margin: '26px 0 12px 0' }}>Manage Bills</h3>
            {bills.length === 0 ? (
              <p style={{ color: '#888', textAlign: 'center', fontStyle: 'italic' }}>No bills added.</p>
            ) : (
              bills.map((bill) => {
                const isDueToday = !bill.isPaid && bill.dueDate === todayStr;
                const isOverdue = !bill.isPaid && Boolean(bill.dueDate) && bill.dueDate < todayStr;
                return (
                  <div key={bill.id} style={{ ...cardStyle, borderLeft: `4px solid ${bill.isPaid ? '#10b981' : bill.isLocked ? '#a855f7' : '#ef4444'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ color: '#10b981', fontWeight: 'bold', fontSize: '1.1em', textDecoration: bill.isPaid ? 'line-through' : 'none' }}>{bill.name}</span>
                        <span style={{ color: '#888', marginLeft: '6px', fontSize: '0.88em' }}>({bill.dueDate || 'No Date'})</span>
                      </div>
                      <div style={{ color: '#10b981', fontWeight: 'bold', fontSize: '1.1em', flexShrink: 0 }}>${(Number(bill.amount) || 0).toFixed(2)}</div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '10px', fontSize: '0.78rem' }}>
                      <span style={{ background: bill.isLocked ? 'rgba(168,85,247,0.18)' : 'rgba(148,163,184,0.14)', color: bill.isLocked ? '#d8b4fe' : '#94a3b8', padding: '2px 7px', borderRadius: '4px', fontWeight: 'bold' }}>
                        {bill.isLocked ? 'LOCKED · AUTO' : 'ONE-TIME'}
                      </span>
                      <span style={{ color: '#aaa' }}>Cycle: {bill.frequency || 'None'}</span>
                      {bill.isPaid && <span style={{ background: 'rgba(16,185,129,0.2)', color: '#10b981', padding: '2px 7px', borderRadius: '4px', fontWeight: 'bold' }}>PAID {bill.datePaid ? `(${bill.datePaid})` : ''}</span>}
                      {isDueToday && <span style={{ background: 'rgba(245,158,11,0.2)', color: '#fbbf24', padding: '2px 7px', borderRadius: '4px', fontWeight: 'bold' }}>DUE TODAY</span>}
                      {isOverdue && <span style={{ background: 'rgba(239,68,68,0.2)', color: '#f87171', padding: '2px 7px', borderRadius: '4px', fontWeight: 'bold' }}>OVERDUE</span>}
                    </div>

                    {bill.photo && (
                      <div style={{ marginBottom: '10px', textAlign: 'center' }}>
                        <img src={bill.photo} alt="Receipt" style={{ height: '80px', borderRadius: '6px', border: '1px solid #333' }} />
                      </div>
                    )}

                    <div style={{ background: '#0a0a0a', border: '1px solid #222', borderRadius: '8px', padding: '10px', marginBottom: '12px' }}>
                      <div style={{ color: '#888', fontSize: '0.78em', textAlign: 'center', textTransform: 'uppercase', marginBottom: '6px' }}>Route To Ledger:</div>
                      <select
                        value={bill.linkedIncomeId || 'None'}
                        onChange={(e) => setBills((prev) => prev.map((b) => (b.id === bill.id ? { ...b, linkedIncomeId: e.target.value } : b)))}
                        style={{ background: '#111', color: '#10b981', border: '1px solid #333', borderRadius: '6px', padding: '9px', width: '100%', fontSize: '0.92em' }}
                      >
                        <option value="None">None (Unbound General Pool)</option>
                        {incomes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                    </div>

                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button onClick={() => togglePaidStatus(bill.id)} style={{ flex: 1, minWidth: '95px', background: '#3b82f6', color: '#fff', border: 'none', padding: '9px 6px', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.84rem' }}>
                        {bill.isPaid ? 'Unmark Paid' : 'Mark Paid ✅'}
                      </button>
                      <button onClick={() => payAndAdvanceBill(bill)} style={{ flex: 1, minWidth: '105px', background: '#10b981', color: '#000', border: 'none', padding: '9px 6px', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.84rem' }}>
                        Pay &amp; Advance 📅
                      </button>
                      <button onClick={() => openEditBillModal(bill)} style={{ background: '#222', color: '#e2e8f0', border: '1px solid #444', padding: '9px 12px', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.84rem' }}>
                        Edit
                      </button>
                      <button onClick={() => deleteItem(bill.id, 'bill', bill.name)} style={{ background: '#222', color: '#ef4444', border: '1px solid #333', padding: '9px 12px', borderRadius: '8px', fontWeight: 'bold' }}>
                        🗑
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
              <button onClick={openNewIncomeModal} style={{ flex: 1, background: '#10b981', color: '#000', border: 'none', padding: '14px', borderRadius: '8px', fontWeight: 'bold', fontSize: '1rem' }}>
                + Add Income
              </button>
              <button onClick={openNewBillModal} style={{ flex: 1, background: '#ef4444', color: '#fff', border: 'none', padding: '14px', borderRadius: '8px', fontWeight: 'bold', fontSize: '1rem' }}>
                + Add Bill
              </button>
            </div>
          </>
        )}

        {activeTab === 'history' && (
          <>
            <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', marginTop: '10px' }}>
              <button onClick={archiveBudget} style={{ flex: 1, background: '#10b981', color: '#000', border: 'none', padding: '12px', borderRadius: '8px', fontWeight: 'bold' }}>
                💾 Save Snapshot
              </button>
              <button onClick={() => setShowExportModal(true)} style={{ flex: 1, background: '#222', color: '#fff', border: '1px solid #3b82f6', padding: '12px', borderRadius: '8px', fontWeight: 'bold' }}>
                📤 Export Logs
              </button>
            </div>

            <h3 style={{ color: '#10b981', textAlign: 'center', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '15px' }}>Historical Snapshots</h3>
            {archives.length === 0 ? (
              <p style={{ color: '#888', textAlign: 'center', fontStyle: 'italic' }}>No archives saved.</p>
            ) : (
              archives.map((arc) => {
                const arcPool = Number(arc.totalPool ?? arc.pool ?? 0);
                const arcUsed = Number(arc.usedCash ?? arc.used ?? 0);
                const arcAvail = Number(arc.availableCash ?? arc.unassignedCash ?? arc.available ?? (arcPool - arcUsed));
                return (
                  <div key={arc.id} style={{ ...cardStyle, borderLeft: '4px solid #f59e0b' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <span style={{ color: '#10b981', fontWeight: 'bold' }}>{arc.date}</span>
                      <button onClick={() => deleteArchive(arc.id, arc.date)} style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: '1.2em', fontWeight: 'bold' }}>×</button>
                    </div>
                    <div style={{ background: '#0a0a0a', border: '1px solid #222', borderRadius: '8px', padding: '12px', display: 'flex', justifyContent: 'space-around', textAlign: 'center', marginBottom: '12px' }}>
                      <div>
                        <div style={{ color: '#888', fontSize: '0.75em', textTransform: 'uppercase', marginBottom: '4px' }}>Pool</div>
                        <div style={{ color: '#fff', fontWeight: 'bold', fontSize: '1.1em' }}>${arcPool.toFixed(2)}</div>
                      </div>
                      <div>
                        <div style={{ color: '#888', fontSize: '0.75em', textTransform: 'uppercase', marginBottom: '4px' }}>Used (All)</div>
                        <div style={{ color: '#f59e0b', fontWeight: 'bold', fontSize: '1.1em' }}>${arcUsed.toFixed(2)}</div>
                      </div>
                      <div>
                        <div style={{ color: '#888', fontSize: '0.75em', textTransform: 'uppercase', marginBottom: '4px' }}>Available</div>
                        <div style={{ color: arcAvail < 0 ? '#ef4444' : '#10b981', fontWeight: 'bold', fontSize: '1.1em' }}>${arcAvail.toFixed(2)}</div>
                      </div>
                    </div>
                    <button onClick={() => setViewingArchive(arc)} style={{ ...btnStyle('#1a1a1a', '#f59e0b'), border: '1px dashed #f59e0b' }}>
                      View Full Ledger
                    </button>
                  </div>
                );
              })
            )}
          </>
        )}

        {activeTab === 'guides' && (
          <div style={{ paddingTop: '10px' }}>
            <h3 style={{ color: '#10b981', textAlign: 'center', margin: '0 0 20px 0', textTransform: 'uppercase' }}>Budgeting Field Guide</h3>
            {GUIDE_DATA.map((item, idx) => (
              <div key={idx} style={{ background: 'rgba(17, 17, 17, 0.95)', borderRadius: '8px', border: '1px solid #222', marginBottom: '10px' }}>
                <button
                  onClick={() => toggleAccordion(idx)}
                  style={{ width: '100%', background: 'transparent', color: openAccordion === idx ? '#10b981' : '#fff', border: 'none', padding: '15px', textAlign: 'left', fontWeight: 'bold', display: 'flex', justifyContent: 'space-between' }}
                >
                  {item.title} <span>{openAccordion === idx ? '▼' : '▶'}</span>
                </button>
                {openAccordion === idx && <div style={{ padding: '0 15px 15px 15px', color: '#ccc', lineHeight: '1.5' }}>{item.content}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* INCOME ADD / EDIT MODAL */}
      {showIncomeModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)', zIndex: 100, padding: '20px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #10b981', paddingBottom: '14px', marginBottom: '18px' }}>
            <h2 style={{ color: '#10b981', margin: 0 }}>{editingIncomeId !== null ? 'EDIT INCOME' : 'LOG INCOME'}</h2>
            <button onClick={() => { setShowIncomeModal(false); setEditingIncomeId(null); }} style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '8px 15px', borderRadius: '6px', fontWeight: 'bold' }}>Close</button>
          </div>
          <input type="text" placeholder="Source Name" value={incName} onChange={(e) => setIncName(e.target.value)} style={inputStyle} />
          <input type="number" step="0.01" inputMode="decimal" placeholder="Amount ($)" value={incAmount} onChange={(e) => setIncAmount(e.target.value)} style={inputStyle} />
          <input type="date" value={incDate} onChange={(e) => setIncDate(e.target.value)} style={inputStyle} />
          <select value={incFreq} onChange={(e) => setIncFreq(e.target.value)} style={inputStyle}>
            <option value="None">None (One-Time)</option>
            <option value="Weekly">Weekly</option>
            <option value="Bi-Weekly">Bi-Weekly</option>
            <option value="Monthly">Monthly</option>
          </select>

          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', background: incLocked ? 'rgba(168,85,247,0.14)' : '#111', border: `1px solid ${incLocked ? '#a855f7' : '#333'}`, borderRadius: '8px', padding: '12px', marginBottom: '16px', cursor: 'pointer' }}>
            <input type="checkbox" checked={incLocked} onChange={(e) => toggleIncLock(e.target.checked)} style={{ width: '18px', height: '18px', accentColor: '#a855f7' }} />
            <div>
              <div style={{ fontWeight: 'bold', color: incLocked ? '#d8b4fe' : '#e2e8f0', fontSize: '0.92rem' }}>Lock to Schedule (Auto-Advance)</div>
              <div style={{ color: '#888', fontSize: '0.78rem', marginTop: '2px' }}>Stays when clearing cycles and auto-rolls forward on date</div>
            </div>
          </label>

          <button onClick={saveIncome} style={btnStyle('#10b981', '#000')}>
            {editingIncomeId !== null ? 'Update Income' : 'Save Income'}
          </button>
        </div>
      )}

      {/* BILL ADD / EDIT MODAL */}
      {showBillModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)', zIndex: 100, padding: '20px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #ef4444', paddingBottom: '14px', marginBottom: '18px' }}>
            <h2 style={{ color: '#ef4444', margin: 0 }}>{editingBillId !== null ? 'EDIT BILL' : 'LOG BILL'}</h2>
            <button onClick={() => { setShowBillModal(false); setEditingBillId(null); }} style={{ background: '#222', color: '#fff', border: '1px solid #555', padding: '8px 15px', borderRadius: '6px', fontWeight: 'bold' }}>Close</button>
          </div>
          <input type="text" placeholder="Bill Name" value={billName} onChange={(e) => setBillName(e.target.value)} style={inputStyle} />
          <input type="number" step="0.01" inputMode="decimal" placeholder="Amount ($)" value={billAmount} onChange={(e) => setBillAmount(e.target.value)} style={inputStyle} />
          <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} style={inputStyle} />
          <select value={billFreq} onChange={(e) => setBillFreq(e.target.value)} style={inputStyle}>
            <option value="None">None (One-Time)</option>
            <option value="Weekly">Weekly</option>
            <option value="Bi-Weekly">Bi-Weekly</option>
            <option value="Monthly">Monthly</option>
          </select>
          <select value={billLinkedInc} onChange={(e) => setBillLinkedInc(e.target.value)} style={inputStyle}>
            <option value="None">None (Unbound General Pool)</option>
            {incomes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>

          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', background: billLocked ? 'rgba(168,85,247,0.14)' : '#111', border: `1px solid ${billLocked ? '#a855f7' : '#333'}`, borderRadius: '8px', padding: '12px', marginBottom: '14px', cursor: 'pointer' }}>
            <input type="checkbox" checked={billLocked} onChange={(e) => toggleBillLock(e.target.checked)} style={{ width: '18px', height: '18px', accentColor: '#a855f7' }} />
            <div>
              <div style={{ fontWeight: 'bold', color: billLocked ? '#d8b4fe' : '#e2e8f0', fontSize: '0.92rem' }}>Lock to Schedule (Auto-Advance)</div>
              <div style={{ color: '#888', fontSize: '0.78rem', marginTop: '2px' }}>Rolls to next due date &amp; resets unpaid when cycle advances</div>
            </div>
          </label>

          <div style={{ display: 'flex', gap: '10px', marginBottom: '15px' }}>
            <label style={{ ...btnStyle('transparent', '#10b981'), border: '1px dashed #10b981', flex: 1, textAlign: 'center', boxSizing: 'border-box' }}>
              📷 Camera<input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={handlePhotoCapture} />
            </label>
            <label style={{ ...btnStyle('transparent', '#3b82f6'), border: '1px dashed #3b82f6', flex: 1, textAlign: 'center', boxSizing: 'border-box' }}>
              🖼 Upload<input type="file" accept="image/*" style={{ display: 'none' }} onChange={handlePhotoCapture} />
            </label>
          </div>
          {billPhoto && (
            <div style={{ textAlign: 'center', marginBottom: '15px' }}>
              <img src={billPhoto} alt="Receipt" style={{ height: '80px', borderRadius: '6px', display: 'block', margin: '0 auto 6px auto' }} />
              <button onClick={() => setBillPhoto(null)} style={{ background: 'transparent', border: 'none', color: '#f87171', fontSize: '0.8rem', fontWeight: 'bold' }}>Remove Photo</button>
            </div>
          )}
          <button onClick={saveBill} style={btnStyle('#ef4444', '#fff')}>
            {editingBillId !== null ? 'Update Bill' : 'Save Bill'}
          </button>
        </div>
      )}

      {/* EXPORT MODAL */}
      {showExportModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.95)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: '#111', padding: '24px', borderRadius: '12px', border: '1px solid #3b82f6', width: '100%' }}>
            <h2 style={{ color: '#3b82f6', margin: '0 0 15px 0', textAlign: 'center' }}>EXPORT LEDGER</h2>
            <button onClick={downloadCSVFile} style={{ ...btnStyle('#10b981', '#000'), marginBottom: '10px' }}>📥 Download CSV</button>
            <button onClick={shareCSV} style={{ ...btnStyle('#3b82f6', '#fff'), marginBottom: '10px' }}>📲 Share CSV</button>
            <button onClick={copyCSVToClipboard} style={{ ...btnStyle('#a855f7', '#fff'), marginBottom: '20px' }}>📋 Copy CSV Text</button>
            <button onClick={() => setShowExportModal(false)} style={{ ...btnStyle('transparent', '#ef4444'), border: '1px dashed #ef4444' }}>Cancel</button>
          </div>
        </div>
      )}

      {/* ARCHIVED STATEMENT MODAL */}
      {viewingArchive && (
        <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 100, padding: '15px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #f59e0b', paddingBottom: '10px', marginBottom: '15px' }}>
            <h2 style={{ color: '#f59e0b', margin: 0, fontSize: '1.1em' }}>ARCHIVED STATEMENT</h2>
            <button onClick={() => setViewingArchive(null)} style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '8px 15px', borderRadius: '6px', fontWeight: 'bold' }}>Close</button>
          </div>
          {renderProfessionalLedger(viewingArchive.incomes || [], viewingArchive.bills || [], viewingArchive.quickSpends || [], 'Archived Master Ledger', viewingArchive.date)}
        </div>
      )}
    </div>
  );
}
