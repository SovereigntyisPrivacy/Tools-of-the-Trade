import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

const DAYS_OF_WEEK = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const STATE_TAX_OPTIONS = [
  { label: 'Arizona (2.5%)', value: 2.5 },
  { label: 'California (9.3%)', value: 9.3 },
  { label: 'Texas (0%)', value: 0.0 },
  { label: 'Nevada (0%)', value: 0.0 },
  { label: 'Custom Flat (5.0%)', value: 5.0 }
];

const LABOR_GUIDES = [
  {
    title: 'Wage & Overtime Rights (FLSA)',
    content: "Under the Fair Labor Standards Act (FLSA), federal law mandates that covered nonexempt employees must receive overtime pay for hours worked over 40 per workweek at a rate not less than time and one-half their regular rates of pay. Employers cannot force you to work 'off the clock' or average your hours across two weeks to avoid overtime.",
    contact: 'Wage and Hour Division (WHD): 1-866-487-9243'
  },
  {
    title: 'Right to Discuss Pay (NLRB)',
    content: 'Under the National Labor Relations Act (NLRA), you have the federally protected right to discuss your wages, hours, and working conditions with your coworkers. If an employer has a policy forbidding you from discussing pay, or if they fire/retaliate against you for doing so, they are breaking federal law.',
    contact: 'National Labor Relations Board: 1-844-762-6572'
  },
  {
    title: 'Workplace Safety (OSHA)',
    content: 'You have the right to a safe workplace. The Occupational Safety and Health Act strictly prohibits employers from retaliating against employees who raise safety or health concerns. You have the right to refuse dangerous work if you genuinely believe it exposes you to an imminent danger of death or serious injury, and your employer cannot fire you for it.',
    contact: 'OSHA Emergency Line: 1-800-321-6742'
  },
  {
    title: '1099 vs W2 Misclassification',
    content: 'Many companies misclassify workers as 1099 Independent Contractors to avoid paying employer taxes, overtime, and benefits. If your employer dictates exactly when, where, and how you do your job, you are legally a W2 employee. Misclassification is tax fraud by the employer.'
  }
];

const makeId = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

const createEmptyWeek = () => ({ SUN: [], MON: [], TUE: [], WED: [], THU: [], FRI: [], SAT: [] });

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

const safeReadNumber = (key, fallback) => {
  const raw = localStorage.getItem(key);
  if (raw === null || raw.trim() === '') return fallback;
  const num = parseFloat(raw);
  return Number.isFinite(num) ? num : fallback;
};

const normalizeWeekShifts = (rawShifts) => {
  const clean = createEmptyWeek();
  if (!rawShifts || typeof rawShifts !== 'object') return clean;
  DAYS_OF_WEEK.forEach((day) => {
    const list = Array.isArray(rawShifts[day]) ? rawShifts[day] : [];
    clean[day] = list
      .filter((s) => s && (s.start || s.end || (s.note && s.note.trim()) || s.isOff))
      .map((s) => ({
        id: s.id || makeId(),
        start: typeof s.start === 'string' ? s.start : '',
        end: typeof s.end === 'string' ? s.end : '',
        note: typeof s.note === 'string' ? s.note : '',
        isOff: Boolean(s.isOff)
      }));
  });
  return clean;
};

const parseMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
};

const calcShiftStats = (start, end) => {
  const sMin = parseMinutes(start);
  const eMin = parseMinutes(end);
  if (sMin === null || eMin === null) return { hours: 0, isOvernight: false, isLong: false };
  const isOvernight = eMin < sMin;
  const diffMin = isOvernight ? (eMin + 1440) - sMin : eMin - sMin;
  const hours = diffMin / 60;
  return { hours, isOvernight, isLong: hours > 14 };
};

const formatHoursHM = (decimalHours) => {
  const num = Number(decimalHours);
  if (!Number.isFinite(num) || num <= 0) return '0h 00m';
  const totalMins = Math.round(num * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
};

const formatTime12 = (timeStr) => {
  const mins = parseMinutes(timeStr);
  if (mins === null) return timeStr || '';
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
};

const getCurrentTime24 = () => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
};

const parseShiftString = (rawStr) => {
  const str = typeof rawStr === 'string' ? rawStr.trim() : '';
  if (!str) return { isOff: false, start: '', end: '', note: '', timeLabel: '', raw: '' };

  const offMatch = str.match(/^OFF(?:\s*-\s*(.*))?$/i);
  if (offMatch) {
    return { isOff: true, start: '', end: '', note: (offMatch[1] || '').trim(), timeLabel: 'OFF', raw: str };
  }

  const timeMatch = str.match(/^(\d{1,2}:\d{2})\s+to\s+(\d{1,2}:\d{2})(?:\s*-\s*(.*))?$/i);
  if (timeMatch) {
    const start = timeMatch[1].padStart(5, '0');
    const end = timeMatch[2].padStart(5, '0');
    const note = (timeMatch[3] || '').trim();
    return { isOff: false, start, end, note, timeLabel: `${formatTime12(start)} – ${formatTime12(end)}`, raw: str };
  }

  return { isOff: false, start: '', end: '', note: str, timeLabel: '', raw: str };
};

const serializeShiftObj = (s) => {
  const cleanNote = (s.note || '').trim();
  if (s.isOff || (!s.start && !s.end)) return cleanNote ? `OFF - ${cleanNote}` : 'OFF';
  if (s.start && s.end) return `${s.start} to ${s.end}${cleanNote ? ` - ${cleanNote}` : ''}`;
  return cleanNote || s.raw || '';
};

const computeFinancials = (totalHours, hourlyRate, taxProfile, stateTax, fedTax, overtimeEnabled = true) => {
  const safeHours = Number.isFinite(totalHours) ? Math.max(0, totalHours) : 0;
  const safeRate = Number.isFinite(hourlyRate) ? Math.max(0, hourlyRate) : 0;
  const safeState = Number.isFinite(stateTax) ? Math.max(0, stateTax) : 0;
  const safeFed = Number.isFinite(fedTax) ? Math.max(0, fedTax) : 0;

  const regHours = overtimeEnabled ? Math.min(safeHours, 40) : safeHours;
  const otHours = overtimeEnabled ? Math.max(0, safeHours - 40) : 0;
  const regPay = regHours * safeRate;
  const otPay = otHours * (safeRate * 1.5);
  const grossPay = regPay + otPay;

  const isW2 = taxProfile === 'W2 Employee';
  const ssTax = isW2 ? grossPay * 0.062 : grossPay * 0.124;
  const medTax = isW2 ? grossPay * 0.0145 : grossPay * 0.029;
  const calculatedStateTax = grossPay * (safeState / 100);
  const calculatedFedTax = grossPay * (safeFed / 100);
  const totalDeductions = ssTax + medTax + calculatedStateTax + calculatedFedTax;
  const netPay = grossPay - totalDeductions;

  return { regHours, otHours, regPay, otPay, grossPay, ssTax, medTax, calculatedStateTax, calculatedFedTax, totalDeductions, netPay };
};

const parseArchiveDate = (dateStr, fallbackId) => {
  if (typeof dateStr === 'string') {
    const mdy = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (mdy) return new Date(parseInt(mdy[3], 10), parseInt(mdy[1], 10) - 1, parseInt(mdy[2], 10));
    const parsed = new Date(dateStr);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const fromId = new Date(Number(fallbackId));
  return !Number.isNaN(fromId.getTime()) ? fromId : new Date();
};

const getMonthMeta = (arc) => {
  const d = parseArchiveDate(arc.dateSaved, arc.id);
  const year = d.getFullYear();
  const monthIdx = d.getMonth();
  const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const label = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { key, label, sortValue: year * 12 + monthIdx, timestamp: d.getTime() };
};

const findActivePunch = (shifts) => {
  const now = new Date();
  const today = DAYS_OF_WEEK[now.getDay()];
  const yesterday = DAYS_OF_WEEK[(now.getDay() + 6) % 7];
  const checkOrder = [yesterday, today, ...DAYS_OF_WEEK.filter((d) => d !== yesterday && d !== today)];
  for (const day of checkOrder) {
    const open = (shifts[day] || []).find((s) => !s.isOff && s.start && !s.end);
    if (open) return { day, shift: open };
  }
  return null;
};

export default function MyShiftTracker() {
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('tracker');
  const [showReport, setShowReport] = useState(false);

  const [hourlyRateInput, setHourlyRateInput] = useState(() => String(safeReadNumber('tot_shift_rate', 16.0)));
  const [taxProfile, setTaxProfile] = useState(() => localStorage.getItem('tot_shift_tax_prof') || 'W2 Employee');
  const [stateTax, setStateTax] = useState(() => safeReadNumber('tot_shift_state_tax', 2.5));
  const [fedTaxInput, setFedTaxInput] = useState(() => String(safeReadNumber('tot_shift_fed_tax', 10.0)));
  const [overtimeEnabled, setOvertimeEnabled] = useState(() => {
    const saved = localStorage.getItem('tot_shift_ot_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [archives, setArchives] = useState(() => {
    const loaded = safeReadJSON('tot_shift_archives', []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [shifts, setShifts] = useState(() => normalizeWeekShifts(safeReadJSON('tot_shift_shifts', null)));

  const [expandedArchives, setExpandedArchives] = useState({});
  const [collapsedMonths, setCollapsedMonths] = useState({});
  const [editingArchiveId, setEditingArchiveId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  const hourlyRate = useMemo(() => {
    const n = parseFloat(hourlyRateInput);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [hourlyRateInput]);

  const fedTax = useMemo(() => {
    const n = parseFloat(fedTaxInput);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }, [fedTaxInput]);

  useEffect(() => { localStorage.setItem('tot_shift_rate', String(hourlyRate)); }, [hourlyRate]);
  useEffect(() => { localStorage.setItem('tot_shift_tax_prof', taxProfile); }, [taxProfile]);
  useEffect(() => { localStorage.setItem('tot_shift_state_tax', String(stateTax)); }, [stateTax]);
  useEffect(() => { localStorage.setItem('tot_shift_fed_tax', String(fedTax)); }, [fedTax]);
  useEffect(() => { localStorage.setItem('tot_shift_ot_enabled', String(overtimeEnabled)); }, [overtimeEnabled]);
  useEffect(() => { localStorage.setItem('tot_shift_archives', JSON.stringify(archives)); }, [archives]);
  useEffect(() => { localStorage.setItem('tot_shift_shifts', JSON.stringify(shifts)); }, [shifts]);

  const handleShiftChange = (day, id, field, value) => {
    setShifts((prev) => ({
      ...prev,
      [day]: prev[day].map((s) => (s.id === id ? { ...s, [field]: value } : s))
    }));
  };

  const addShift = (day) => {
    setShifts((prev) => ({
      ...prev,
      [day]: [...prev[day], { id: makeId(), start: '', end: '', note: '', isOff: false }]
    }));
  };

  const addDayOff = (day) => {
    setShifts((prev) => ({
      ...prev,
      [day]: [...prev[day], { id: makeId(), start: '', end: '', note: 'Off', isOff: true }]
    }));
  };

  const removeShift = (day, id) => {
    setShifts((prev) => ({ ...prev, [day]: prev[day].filter((s) => s.id !== id) }));
  };

  const clearWeek = () => {
    if (!window.confirm('Clear all shifts and notes for this week?')) return;
    setShifts(createEmptyWeek());
  };

  const activePunch = useMemo(() => findActivePunch(shifts), [shifts]);
  const isCurrentlyPunchedIn = Boolean(activePunch);

  const handleSmartPunch = () => {
    const timeStr = getCurrentTime24();
    if (activePunch) {
      const { day, shift } = activePunch;
      setShifts((prev) => ({
        ...prev,
        [day]: prev[day].map((s) => (s.id === shift.id ? { ...s, end: timeStr } : s))
      }));
      return;
    }
    const today = DAYS_OF_WEEK[new Date().getDay()];
    setShifts((prev) => ({
      ...prev,
      [today]: [...prev[today], { id: makeId(), start: timeStr, end: '', note: '', isOff: false }]
    }));
  };

  const { totalHours, dailyBreakdown } = useMemo(() => {
    let total = 0;
    const breakdown = [];
    DAYS_OF_WEEK.forEach((day) => {
      let dayHours = 0;
      const shiftStrs = [];
      (shifts[day] || []).forEach((shift) => {
        if (shift.isOff) {
          shiftStrs.push(serializeShiftObj(shift));
        } else if (shift.start && shift.end) {
          const { hours } = calcShiftStats(shift.start, shift.end);
          dayHours += hours;
          total += hours;
          shiftStrs.push(serializeShiftObj(shift));
        } else if (!shift.start && !shift.end && shift.note && shift.note.trim()) {
          shiftStrs.push(`OFF - ${shift.note.trim()}`);
        }
      });
      if (shiftStrs.length > 0) breakdown.push({ day, hours: dayHours.toFixed(2), shifts: shiftStrs });
    });
    return { totalHours: total, dailyBreakdown: breakdown };
  }, [shifts]);

  const financials = useMemo(
    () => computeFinancials(totalHours, hourlyRate, taxProfile, stateTax, fedTax, overtimeEnabled),
    [totalHours, hourlyRate, taxProfile, stateTax, fedTax, overtimeEnabled]
  );

  const saveToArchive = () => {
    if (dailyBreakdown.length === 0) return alert('Log at least one shift or day-off note before saving.');
    if (activePunch) {
      const ok = window.confirm(
        `You still have an open shift on ${activePunch.day} (${formatTime12(activePunch.shift.start)}). Open shifts are not included in saved totals. Save anyway?`
      );
      if (!ok) return;
    }
    const newId = Date.now();
    const newArchive = {
      id: newId,
      dateSaved: new Date().toLocaleDateString('en-US'),
      totalHours: totalHours.toFixed(2),
      grossPay: financials.grossPay.toFixed(2),
      netPay: financials.netPay.toFixed(2),
      breakdown: dailyBreakdown
    };
    const meta = getMonthMeta(newArchive);
    setArchives((prev) => [newArchive, ...prev]);
    setExpandedArchives((prev) => ({ ...prev, [newId]: true }));
    setCollapsedMonths((prev) => ({ ...prev, [meta.key]: false }));
    setShowReport(false);
    setShifts(createEmptyWeek());
    setActiveTab('archives');
  };

  const monthlyArchives = useMemo(() => {
    const groups = new Map();
    archives.forEach((arc) => {
      const meta = getMonthMeta(arc);
      if (!groups.has(meta.key)) {
        groups.set(meta.key, { key: meta.key, label: meta.label, sortValue: meta.sortValue, items: [], totalHours: 0, totalGross: 0, totalNet: 0 });
      }
      const g = groups.get(meta.key);
      g.items.push({ arc, timestamp: meta.timestamp });
      g.totalHours += parseFloat(arc.totalHours) || 0;
      g.totalGross += parseFloat(arc.grossPay) || 0;
      g.totalNet += parseFloat(arc.netPay) || 0;
    });
    return Array.from(groups.values())
      .sort((a, b) => b.sortValue - a.sortValue)
      .map((g) => ({
        ...g,
        items: g.items
          .sort((a, b) => b.timestamp - a.timestamp || Number(b.arc.id) - Number(a.arc.id))
          .map((x) => x.arc)
      }));
  }, [archives]);

  const toggleArchiveCard = (id) => {
    if (editingArchiveId === id) return;
    setExpandedArchives((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleMonthGroup = (key) => {
    setCollapsedMonths((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const deleteArchive = (id, dateSaved) => {
    if (!window.confirm(`Delete saved timesheet from ${dateSaved}? This cannot be undone.`)) return;
    setArchives((prev) => prev.filter((a) => a.id !== id));
    if (editingArchiveId === id) {
      setEditingArchiveId(null);
      setEditDraft(null);
    }
  };

  const startEditArchive = (arc) => {
    const hrs = parseFloat(arc.totalHours) || 0;
    const gross = parseFloat(arc.grossPay) || 0;
    const effectiveHrs = overtimeEnabled && hrs > 40 ? 40 + (hrs - 40) * 1.5 : hrs;
    const inferredRate = effectiveHrs > 0 ? (gross / effectiveHrs).toFixed(2) : String(hourlyRate);
    const parsedBreakdown = (arc.breakdown || []).map((b) => ({
      id: makeId(),
      day: b.day,
      shifts: (b.shifts || []).map((str) => ({ id: makeId(), ...parseShiftString(str) }))
    }));
    setEditingArchiveId(arc.id);
    setExpandedArchives((prev) => ({ ...prev, [arc.id]: true }));
    setEditDraft({
      id: arc.id,
      dateSaved: arc.dateSaved || '',
      grossPay: String(arc.grossPay ?? '0.00'),
      netPay: String(arc.netPay ?? '0.00'),
      rateInput: inferredRate,
      breakdown: parsedBreakdown
    });
  };

  const cancelEditArchive = () => {
    setEditingArchiveId(null);
    setEditDraft(null);
  };

  const computeDraftTotals = (draft) => {
    let total = 0;
    const nextBreakdown = draft.breakdown
      .map((dayBlock) => {
        let dayHrs = 0;
        const shiftStrs = [];
        dayBlock.shifts.forEach((s) => {
          if (s.isOff) {
            shiftStrs.push(serializeShiftObj(s));
          } else if (s.start && s.end) {
            dayHrs += calcShiftStats(s.start, s.end).hours;
            shiftStrs.push(serializeShiftObj(s));
          } else if (s.note && s.note.trim()) {
            shiftStrs.push(`OFF - ${s.note.trim()}`);
          }
        });
        total += dayHrs;
        return { day: dayBlock.day, hours: dayHrs.toFixed(2), shifts: shiftStrs };
      })
      .filter((b) => b.shifts.length > 0);
    return { totalHours: total, breakdown: nextBreakdown };
  };

  const updateDraftShift = (dayIdx, shiftId, field, value) => {
    setEditDraft((prev) => ({
      ...prev,
      breakdown: prev.breakdown.map((b, idx) =>
        idx === dayIdx ? { ...b, shifts: b.shifts.map((s) => (s.id === shiftId ? { ...s, [field]: value } : s)) } : b
      )
    }));
  };

  const removeDraftShift = (dayIdx, shiftId) => {
    setEditDraft((prev) => ({
      ...prev,
      breakdown: prev.breakdown
        .map((b, idx) => (idx === dayIdx ? { ...b, shifts: b.shifts.filter((s) => s.id !== shiftId) } : b))
        .filter((b) => b.shifts.length > 0)
    }));
  };

  const addDraftShift = (dayIdx, isOff = false) => {
    setEditDraft((prev) => ({
      ...prev,
      breakdown: prev.breakdown.map((b, idx) =>
        idx === dayIdx
          ? { ...b, shifts: [...b.shifts, { id: makeId(), start: '', end: '', note: isOff ? 'Off' : '', isOff, raw: '' }] }
          : b
      )
    }));
  };

  const recalcDraftPay = () => {
    if (!editDraft) return;
    const { totalHours: draftHours } = computeDraftTotals(editDraft);
    const r = parseFloat(editDraft.rateInput);
    const fin = computeFinancials(draftHours, Number.isFinite(r) ? r : hourlyRate, taxProfile, stateTax, fedTax, overtimeEnabled);
    setEditDraft((prev) => ({ ...prev, grossPay: fin.grossPay.toFixed(2), netPay: fin.netPay.toFixed(2) }));
  };

  const saveEditArchive = () => {
    if (!editDraft) return;
    const { totalHours: draftHours, breakdown } = computeDraftTotals(editDraft);
    const grossNum = parseFloat(editDraft.grossPay);
    const netNum = parseFloat(editDraft.netPay);
    const updated = {
      id: editDraft.id,
      dateSaved: editDraft.dateSaved.trim() || new Date().toLocaleDateString('en-US'),
      totalHours: draftHours.toFixed(2),
      grossPay: (Number.isFinite(grossNum) ? grossNum : 0).toFixed(2),
      netPay: (Number.isFinite(netNum) ? netNum : 0).toFixed(2),
      breakdown
    };
    setArchives((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setEditingArchiveId(null);
    setEditDraft(null);
  };

  const cardStyle = { background: '#111', borderRadius: '12px', border: '1px solid #222', padding: '18px', marginBottom: '18px' };
  const inputStyle = { background: '#000', color: '#fff', border: '1px solid #333', padding: '10px', borderRadius: '6px', width: '100%', fontSize: '0.95rem', boxSizing: 'border-box' };
  const labelStyle = { color: '#888', fontSize: '0.8rem', textTransform: 'uppercase', fontWeight: 'bold', marginBottom: '6px', display: 'block' };

  const renderParsedShiftLine = (rawStr, key) => {
    const parsed = parseShiftString(rawStr);
    if (parsed.isOff) {
      return (
        <div key={key} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '6px 8px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', marginTop: '4px' }}>
          <span style={{ background: 'rgba(148,163,184,0.16)', color: '#cbd5e1', fontSize: '0.72rem', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', flexShrink: 0, letterSpacing: '0.5px' }}>
            OFF
          </span>
          {parsed.note && <span style={{ color: '#aaa', fontSize: '0.85rem', lineHeight: '1.35' }}>{parsed.note}</span>}
        </div>
      );
    }
    return (
      <div key={key} style={{ padding: '6px 8px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', marginTop: '4px', textAlign: 'left' }}>
        {parsed.timeLabel && <div style={{ color: '#e2e8f0', fontSize: '0.84rem', fontWeight: '600' }}>{parsed.timeLabel}</div>}
        {parsed.note && <div style={{ color: '#94a3b8', fontSize: '0.82rem', marginTop: '2px', lineHeight: '1.35' }}>{parsed.note}</div>}
      </div>
    );
  };

  return (
    <div className="view-wrapper" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#000', color: '#fff' }}>
      <header style={{ borderBottom: '1px solid #222', padding: '14px 68px 14px 15px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
        <button onClick={() => navigate(-1)} style={{ background: '#222', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '6px', fontWeight: 'bold', flexShrink: 0 }}>
          ← Hub
        </button>
        <h2 style={{ margin: 0, color: '#10b981', fontSize: '1.15rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          My Schedule
        </h2>
      </header>

      <div style={{ display: 'flex', padding: '12px 15px', gap: '8px' }}>
        {[
          { id: 'tracker', label: 'Tracker' },
          { id: 'guides', label: 'Guides & Info' },
          { id: 'archives', label: `Archives${archives.length ? ` (${archives.length})` : ''}` }
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                flex: 1, minWidth: 0, padding: '11px 6px', borderRadius: '8px', border: 'none', fontWeight: 'bold',
                fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                background: active ? '#10b981' : '#222', color: active ? '#000' : '#999'
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div style={{ padding: '0 15px 100px 15px', overflowY: 'auto' }}>
        {activeTab === 'tracker' && (
          <>
            <button
              onClick={handleSmartPunch}
              style={{
                width: '100%', background: isCurrentlyPunchedIn ? '#ef4444' : '#10b981', color: isCurrentlyPunchedIn ? '#fff' : '#000',
                border: 'none', padding: isCurrentlyPunchedIn ? '16px 20px' : '20px', borderRadius: '12px', fontWeight: '900', marginBottom: '18px',
                boxShadow: isCurrentlyPunchedIn ? '0 0 20px rgba(239, 68, 68, 0.35)' : '0 0 20px rgba(16, 185, 129, 0.35)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px'
              }}
            >
              <span style={{ fontSize: '1.45rem', letterSpacing: '2px', textTransform: 'uppercase' }}>
                {isCurrentlyPunchedIn ? 'CLOCK OUT' : 'CLOCK IN'}
              </span>
              {activePunch && (
                <span style={{ fontSize: '0.82rem', fontWeight: '600', opacity: 0.92 }}>
                  Active since {activePunch.day} at {formatTime12(activePunch.shift.start)}
                </span>
              )}
            </button>

            <div style={{ ...cardStyle, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '4px solid #10b981' }}>
              <div style={{ width: '48%' }}>
                <label style={labelStyle}>My Hourly Rate</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: '#10b981', fontWeight: 'bold', fontSize: '1.2rem' }}>$</span>
                  <input type="number" step="0.25" inputMode="decimal" value={hourlyRateInput} onChange={(e) => setHourlyRateInput(e.target.value)} style={inputStyle} />
                </div>
              </div>
              <div style={{ width: '48%', textAlign: 'right' }}>
                <label style={labelStyle}>Total Hours</label>
                <div style={{ color: '#10b981', fontSize: '1.65rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                  {formatHoursHM(totalHours)}
                </div>
              </div>
            </div>

            <div style={cardStyle}>
              <h3 style={{ color: '#10b981', margin: '0 0 18px 0', textAlign: 'center' }}>This Week&apos;s Shifts</h3>

              {DAYS_OF_WEEK.map((day) => {
                const dayList = shifts[day] || [];
                const dayWorkedHours = dayList.reduce((acc, s) => (s.isOff || !s.start || !s.end ? acc : acc + calcShiftStats(s.start, s.end).hours), 0);
                const hasOff = dayList.some((s) => s.isOff);
                const hasOpen = dayList.some((s) => !s.isOff && s.start && !s.end);

                return (
                  <div key={day} style={{ marginBottom: '14px', borderBottom: '1px dashed #222', paddingBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: dayList.length > 0 ? '10px' : '0' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '1rem', color: dayWorkedHours > 0 || hasOpen ? '#10b981' : hasOff ? '#94a3b8' : '#fff' }}>{day}</strong>
                        {dayWorkedHours > 0 && <span style={{ fontSize: '0.8rem', color: '#888' }}>{formatHoursHM(dayWorkedHours)}</span>}
                        {dayWorkedHours === 0 && hasOff && (
                          <span style={{ fontSize: '0.7rem', background: 'rgba(148,163,184,0.18)', color: '#cbd5e1', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>OFF</span>
                        )}
                        {hasOpen && (
                          <span style={{ fontSize: '0.7rem', background: 'rgba(239,68,68,0.18)', color: '#fca5a5', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>LIVE</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button onClick={() => addDayOff(day)} style={{ background: 'rgba(148,163,184,0.1)', color: '#cbd5e1', border: '1px solid #475569', padding: '5px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' }}>
                          DAY OFF
                        </button>
                        <button onClick={() => addShift(day)} style={{ background: 'rgba(16,185,129,0.1)', color: '#10b981', border: '1px solid #10b981', padding: '5px 9px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' }}>
                          + SHIFT
                        </button>
                      </div>
                    </div>

                    {dayList.map((shift) => {
                      if (shift.isOff) {
                        return (
                          <div key={shift.id} style={{ marginBottom: '10px', background: 'rgba(148,163,184,0.06)', padding: '10px', borderRadius: '8px', border: '1px solid #334155' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ background: 'rgba(148,163,184,0.2)', color: '#e2e8f0', padding: '6px 8px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 'bold', flexShrink: 0 }}>
                                OFF · 0h 00m
                              </span>
                              <input
                                type="text"
                                placeholder="Reason (Off, Holiday, Canceled...)"
                                value={shift.note || ''}
                                onChange={(e) => handleShiftChange(day, shift.id, 'note', e.target.value)}
                                style={{ ...inputStyle, padding: '8px', fontSize: '0.9rem', color: '#ccc' }}
                              />
                              <button onClick={() => removeShift(day, shift.id)} style={{ background: 'transparent', color: '#ef4444', border: 'none', padding: '6px', fontSize: '1.1rem', fontWeight: 'bold', flexShrink: 0 }}>
                                ×
                              </button>
                            </div>
                          </div>
                        );
                      }

                      const stats = calcShiftStats(shift.start, shift.end);
                      const showWarning = stats.isOvernight || stats.isLong;

                      return (
                        <div key={shift.id} style={{ marginBottom: '10px', background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px', border: showWarning ? '1px solid #f59e0b' : '1px solid #333' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
                            <input type="time" value={shift.start} onChange={(e) => handleShiftChange(day, shift.id, 'start', e.target.value)} style={{ ...inputStyle, padding: '8px', flex: 1, minWidth: 0 }} />
                            <span style={{ color: '#666', fontSize: '0.85rem' }}>to</span>
                            <input type="time" value={shift.end} onChange={(e) => handleShiftChange(day, shift.id, 'end', e.target.value)} style={{ ...inputStyle, padding: '8px', flex: 1, minWidth: 0 }} />
                            <button onClick={() => removeShift(day, shift.id)} style={{ background: 'transparent', color: '#ef4444', border: 'none', padding: '6px', fontSize: '1.1rem', fontWeight: 'bold', flexShrink: 0 }}>
                              ×
                            </button>
                          </div>
                          {showWarning && (
                            <div style={{ background: 'rgba(245,158,11,0.14)', color: '#fbbf24', fontSize: '0.78rem', padding: '6px 8px', borderRadius: '6px', marginBottom: '8px', fontWeight: '600' }}>
                              {stats.isOvernight ? `Overnight shift (${formatHoursHM(stats.hours)}) — double-check AM/PM` : `Long shift (${formatHoursHM(stats.hours)}) — confirm times`}
                            </div>
                          )}
                          <input
                            type="text"
                            placeholder="Shift notes (job site, delays, coverage)..."
                            value={shift.note || ''}
                            onChange={(e) => handleShiftChange(day, shift.id, 'note', e.target.value)}
                            style={{ ...inputStyle, padding: '8px', fontSize: '0.9rem', color: '#bbb' }}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              <button onClick={clearWeek} style={{ width: '100%', background: 'rgba(239,68,68,0.1)', color: '#ef4444', border: '1px solid #ef4444', padding: '13px', borderRadius: '8px', fontWeight: 'bold', marginTop: '8px' }}>
                CLEAR WEEK
              </button>
            </div>

            <div style={{ ...cardStyle, borderLeft: '4px solid #10b981' }}>
              <h3 style={{ color: '#10b981', margin: '0 0 18px 0', textTransform: 'uppercase', textAlign: 'center' }}>Paycheck Estimator</h3>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '1.02rem' }}>
                <span style={{ color: '#ccc' }}>Regular Pay ({formatHoursHM(financials.regHours)})</span>
                <span style={{ fontWeight: 'bold' }}>${financials.regPay.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px', borderBottom: '1px solid #333', paddingBottom: '14px', fontSize: '1.02rem', color: overtimeEnabled ? '#fff' : '#666' }}>
                <span style={{ color: overtimeEnabled ? '#ccc' : '#666' }}>
                  Overtime Pay ({overtimeEnabled ? formatHoursHM(financials.otHours) : 'Off'})
                </span>
                <span style={{ fontWeight: 'bold' }}>${financials.otPay.toFixed(2)}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <label style={{ ...labelStyle, margin: 0, width: '60%' }}>Overtime (1.5x &gt; 40h)</label>
                <button
                  type="button"
                  onClick={() => setOvertimeEnabled((prev) => !prev)}
                  style={{
                    background: overtimeEnabled ? 'rgba(16,185,129,0.18)' : '#1a1a1a',
                    color: overtimeEnabled ? '#10b981' : '#888',
                    border: `1px solid ${overtimeEnabled ? '#10b981' : '#444'}`,
                    padding: '7px 14px',
                    borderRadius: '6px',
                    fontWeight: 'bold',
                    fontSize: '0.82rem',
                    minWidth: '84px'
                  }}
                >
                  {overtimeEnabled ? 'ON (1.5x)' : 'OFF (1x)'}
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <label style={{ ...labelStyle, margin: 0, width: '40%' }}>Tax Profile</label>
                <select value={taxProfile} onChange={(e) => setTaxProfile(e.target.value)} style={{ ...inputStyle, width: '56%', color: '#3b82f6', fontWeight: 'bold' }}>
                  <option value="W2 Employee">W2 Employee</option>
                  <option value="1099 Contractor">1099 Contractor</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <label style={{ ...labelStyle, margin: 0, width: '40%' }}>State Tax</label>
                <select value={stateTax} onChange={(e) => setStateTax(parseFloat(e.target.value))} style={{ ...inputStyle, width: '56%' }}>
                  {STATE_TAX_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', borderBottom: '1px dashed #333', paddingBottom: '18px' }}>
                <label style={{ ...labelStyle, margin: 0, width: '40%' }}>Fed Tax (%)</label>
                <div style={{ width: '56%', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="number" step="0.5" inputMode="decimal" value={fedTaxInput} onChange={(e) => setFedTaxInput(e.target.value)} style={inputStyle} />
                  <span style={{ color: '#666', fontWeight: 'bold' }}>%</span>
                </div>
              </div>

              <h4 style={{ color: '#fff', textTransform: 'uppercase', fontSize: '0.88rem', textAlign: 'center', marginBottom: '14px' }}>Estimated Deductions</h4>

              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', color: '#888', fontSize: '0.94rem' }}>
                <span>Social Security (FICA)</span><span>-${financials.ssTax.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', color: '#888', fontSize: '0.94rem' }}>
                <span>Medicare (FICA)</span><span>-${financials.medTax.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', color: '#888', fontSize: '0.94rem' }}>
                <span>Federal Tax ({fedTax}%)</span><span>-${financials.calculatedFedTax.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '18px', color: '#888', fontSize: '0.94rem', borderBottom: '1px solid #333', paddingBottom: '14px' }}>
                <span>State Tax ({stateTax}%)</span><span>-${financials.calculatedStateTax.toFixed(2)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '1.18rem' }}>
                <strong style={{ color: '#fff' }}>Est. Net Pay</strong>
                <strong style={{ color: '#10b981', fontSize: '1.4rem' }}>${financials.netPay.toFixed(2)}</strong>
              </div>

              <button onClick={() => setShowReport(true)} style={{ width: '100%', background: '#10b981', color: '#000', border: 'none', padding: '15px', borderRadius: '8px', fontWeight: 'bold', marginTop: '22px', fontSize: '1rem' }}>
                VIEW FULL REPORT
              </button>
            </div>
          </>
        )}

        {activeTab === 'guides' && (
          <div style={{ ...cardStyle, borderTop: '4px solid #3b82f6' }}>
            <h2 style={{ color: '#3b82f6', margin: '0 0 18px 0', textTransform: 'uppercase', textAlign: 'center', fontSize: '1.2rem' }}>Worker&apos;s Rights</h2>
            {LABOR_GUIDES.map((guide, idx) => (
              <div key={idx} style={{ background: '#0a0a0a', padding: '14px', borderRadius: '8px', marginBottom: '14px', borderLeft: '2px solid #3b82f6' }}>
                <strong style={{ color: '#fff', fontSize: '1.05rem', display: 'block', marginBottom: '6px' }}>{guide.title}</strong>
                <p style={{ color: '#ccc', lineHeight: '1.5', fontSize: '0.92rem', margin: '0 0 10px 0' }}>{guide.content}</p>
                {guide.contact && (
                  <div style={{ background: 'rgba(59,130,246,0.12)', color: '#60a5fa', padding: '9px 10px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.86rem' }}>
                    {guide.contact}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {activeTab === 'archives' && (
          <div style={{ ...cardStyle, borderTop: '4px solid #a855f7', padding: '16px 14px' }}>
            <h2 style={{ color: '#a855f7', margin: '0 0 16px 0', textTransform: 'uppercase', textAlign: 'center', fontSize: '1.15rem' }}>
              Saved Timesheets
            </h2>

            {monthlyArchives.length === 0 ? (
              <p style={{ color: '#888', textAlign: 'center', fontStyle: 'italic' }}>No timesheets saved yet.</p>
            ) : (
              monthlyArchives.map((month) => {
                const isMonthCollapsed = Boolean(collapsedMonths[month.key]);
                return (
                  <div key={month.key} style={{ marginBottom: '18px' }}>
                    <button
                      onClick={() => toggleMonthGroup(month.key)}
                      style={{
                        width: '100%', background: 'rgba(168,85,247,0.12)', border: '1px solid rgba(168,85,247,0.35)', borderRadius: '8px',
                        padding: '10px 12px', marginBottom: isMonthCollapsed ? '0' : '10px', color: '#fff',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '0.96rem', color: '#d8b4fe', textTransform: 'uppercase' }}>{month.label}</div>
                        <div style={{ fontSize: '0.78rem', color: '#9ca3af', marginTop: '2px' }}>
                          {month.items.length} {month.items.length === 1 ? 'week' : 'weeks'} · {formatHoursHM(month.totalHours)} · Gross ${month.totalGross.toFixed(2)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: '8px' }}>
                        <div style={{ color: '#10b981', fontWeight: 'bold', fontSize: '0.95rem' }}>${month.totalNet.toFixed(2)}</div>
                        <div style={{ fontSize: '0.72rem', color: '#a855f7' }}>{isMonthCollapsed ? '▸ Show' : '▾ Hide'}</div>
                      </div>
                    </button>

                    {!isMonthCollapsed &&
                      month.items.map((arc) => {
                        const isExpanded = Boolean(expandedArchives[arc.id]);
                        const isEditing = editingArchiveId === arc.id && editDraft;

                        return (
                          <div key={arc.id} style={{ background: '#0a0a0a', borderRadius: '8px', marginBottom: '10px', border: '1px solid #222', borderLeft: '3px solid #a855f7', overflow: 'hidden' }}>
                            <div onClick={() => toggleArchiveCard(arc.id)} style={{ padding: '12px', cursor: isEditing ? 'default' : 'pointer' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                <strong style={{ color: '#fff', fontSize: '0.95rem', whiteSpace: 'nowrap' }}>Saved {arc.dateSaved}</strong>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap' }}>
                                  <span style={{ color: '#10b981', fontWeight: 'bold', fontSize: '0.96rem' }}>Net ${arc.netPay}</span>
                                  {!isEditing && <span style={{ color: '#888', fontSize: '0.85rem' }}>{isExpanded ? '▾' : '▸'}</span>}
                                </div>
                              </div>
                              <div style={{ color: '#888', fontSize: '0.82rem', marginTop: '4px', display: 'flex', justifyContent: 'space-between' }}>
                                <span>{formatHoursHM(arc.totalHours)} logged</span>
                                <span>Gross ${arc.grossPay}</span>
                              </div>
                            </div>

                            {isExpanded && !isEditing && (
                              <div style={{ borderTop: '1px dashed #2a2a2a', padding: '10px 12px 12px 12px' }}>
                                {(arc.breakdown || []).length === 0 ? (
                                  <div style={{ color: '#666', fontSize: '0.84rem', fontStyle: 'italic' }}>No daily breakdown recorded.</div>
                                ) : (
                                  (arc.breakdown || []).map((b, i) => {
                                    const dayHrsNum = parseFloat(b.hours) || 0;
                                    return (
                                      <div
                                        key={`${b.day}_${i}`}
                                        style={{
                                          marginBottom: i < arc.breakdown.length - 1 ? '10px' : '0',
                                          paddingBottom: i < arc.breakdown.length - 1 ? '8px' : '0',
                                          borderBottom: i < arc.breakdown.length - 1 ? '1px solid #181818' : 'none'
                                        }}
                                      >
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                          <strong style={{ color: '#d8b4fe', fontSize: '0.86rem' }}>{b.day}</strong>
                                          <span style={{ color: dayHrsNum > 0 ? '#fff' : '#94a3b8', fontSize: '0.82rem', fontWeight: 'bold' }}>
                                            {formatHoursHM(dayHrsNum)}
                                          </span>
                                        </div>
                                        {(b.shifts || []).map((s, sIdx) => renderParsedShiftLine(s, `${b.day}_${sIdx}`))}
                                      </div>
                                    );
                                  })
                                )}

                                <div style={{ display: 'flex', gap: '8px', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #222' }}>
                                  <button onClick={() => startEditArchive(arc)} style={{ flex: 1, background: 'rgba(59,130,246,0.14)', color: '#60a5fa', border: '1px solid #3b82f6', padding: '8px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.82rem' }}>
                                    Edit Entry
                                  </button>
                                  <button onClick={() => deleteArchive(arc.id, arc.dateSaved)} style={{ flex: 1, background: 'rgba(239,68,68,0.12)', color: '#f87171', border: '1px solid #ef4444', padding: '8px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.82rem' }}>
                                    Delete
                                  </button>
                                </div>
                              </div>
                            )}

                            {isEditing && (() => {
                              const draftPreview = computeDraftTotals(editDraft);
                              return (
                                <div style={{ borderTop: '1px solid #3b82f6', padding: '12px', background: '#0d0d12' }}>
                                  <div style={{ marginBottom: '10px' }}>
                                    <label style={labelStyle}>Date Saved (M/D/YYYY)</label>
                                    <input type="text" value={editDraft.dateSaved} onChange={(e) => setEditDraft((prev) => ({ ...prev, dateSaved: e.target.value }))} style={{ ...inputStyle, padding: '8px' }} />
                                  </div>

                                  {editDraft.breakdown.map((dayBlock, dayIdx) => (
                                    <div key={dayBlock.id} style={{ marginBottom: '12px', padding: '10px', background: '#111', borderRadius: '8px', border: '1px solid #262626' }}>
                                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                        <strong style={{ color: '#d8b4fe', fontSize: '0.88rem' }}>{dayBlock.day}</strong>
                                        <button onClick={() => addDraftShift(dayIdx, false)} style={{ background: 'rgba(16,185,129,0.12)', color: '#10b981', border: '1px solid #10b981', padding: '3px 7px', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 'bold' }}>
                                          + Shift
                                        </button>
                                      </div>

                                      {dayBlock.shifts.map((s) => (
                                        <div key={s.id} style={{ marginBottom: '8px' }}>
                                          {!s.isOff && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' }}>
                                              <input type="time" value={s.start} onChange={(e) => updateDraftShift(dayIdx, s.id, 'start', e.target.value)} style={{ ...inputStyle, padding: '6px', flex: 1, minWidth: 0 }} />
                                              <span style={{ color: '#666', fontSize: '0.8rem' }}>to</span>
                                              <input type="time" value={s.end} onChange={(e) => updateDraftShift(dayIdx, s.id, 'end', e.target.value)} style={{ ...inputStyle, padding: '6px', flex: 1, minWidth: 0 }} />
                                              <button onClick={() => removeDraftShift(dayIdx, s.id)} style={{ background: 'transparent', color: '#ef4444', border: 'none', padding: '4px', fontSize: '1.1rem', fontWeight: 'bold' }}>×</button>
                                            </div>
                                          )}
                                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                            {s.isOff && <span style={{ background: 'rgba(148,163,184,0.2)', color: '#cbd5e1', padding: '4px 6px', borderRadius: '4px', fontSize: '0.72rem', fontWeight: 'bold' }}>OFF</span>}
                                            <input type="text" placeholder="Notes..." value={s.note} onChange={(e) => updateDraftShift(dayIdx, s.id, 'note', e.target.value)} style={{ ...inputStyle, padding: '6px 8px', fontSize: '0.85rem' }} />
                                            {s.isOff && <button onClick={() => removeDraftShift(dayIdx, s.id)} style={{ background: 'transparent', color: '#ef4444', border: 'none', padding: '4px', fontSize: '1.1rem', fontWeight: 'bold' }}>×</button>}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  ))}

                                  <div style={{ background: '#111', padding: '10px', borderRadius: '8px', border: '1px solid #262626', marginBottom: '10px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', marginBottom: '10px' }}>
                                      <span style={{ color: '#aaa' }}>Recalculated Hours:</span>
                                      <strong style={{ color: '#10b981' }}>{formatHoursHM(draftPreview.totalHours)}</strong>
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', marginBottom: '10px' }}>
                                      <div style={{ flex: 1 }}>
                                        <label style={labelStyle}>Rate ($/hr)</label>
                                        <input type="number" step="0.25" inputMode="decimal" value={editDraft.rateInput} onChange={(e) => setEditDraft((prev) => ({ ...prev, rateInput: e.target.value }))} style={{ ...inputStyle, padding: '7px' }} />
                                      </div>
                                      <button onClick={recalcDraftPay} style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid #10b981', padding: '8px 10px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                        Recalc Pay
                                      </button>
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                      <div style={{ flex: 1 }}>
                                        <label style={labelStyle}>Gross ($)</label>
                                        <input type="number" step="0.01" inputMode="decimal" value={editDraft.grossPay} onChange={(e) => setEditDraft((prev) => ({ ...prev, grossPay: e.target.value }))} style={{ ...inputStyle, padding: '7px' }} />
                                      </div>
                                      <div style={{ flex: 1 }}>
                                        <label style={labelStyle}>Net ($)</label>
                                        <input type="number" step="0.01" inputMode="decimal" value={editDraft.netPay} onChange={(e) => setEditDraft((prev) => ({ ...prev, netPay: e.target.value }))} style={{ ...inputStyle, padding: '7px' }} />
                                      </div>
                                    </div>
                                  </div>

                                  <div style={{ display: 'flex', gap: '8px' }}>
                                    <button onClick={saveEditArchive} style={{ flex: 1, background: '#10b981', color: '#000', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.88rem' }}>Save Changes</button>
                                    <button onClick={cancelEditArchive} style={{ flex: 1, background: '#222', color: '#ccc', border: 'none', padding: '10px', borderRadius: '6px', fontWeight: 'bold', fontSize: '0.88rem' }}>Cancel</button>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {showReport && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: '#000', zIndex: 100, padding: '18px 16px 32px 16px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #10b981', paddingBottom: '14px', marginBottom: '18px' }}>
            <h2 style={{ color: '#10b981', margin: 0, textTransform: 'uppercase', fontSize: '1.2rem' }}>Timesheet Report</h2>
            <button onClick={() => setShowReport(false)} style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '8px 15px', borderRadius: '6px', fontWeight: 'bold' }}>Close</button>
          </div>

          {activePunch && (
            <div style={{ background: 'rgba(245,158,11,0.14)', border: '1px solid #f59e0b', color: '#fbbf24', padding: '10px 12px', borderRadius: '8px', marginBottom: '16px', fontSize: '0.85rem', fontWeight: '600' }}>
              Open shift on {activePunch.day} (clocked in at {formatTime12(activePunch.shift.start)}) is still running and not counted in totals below.
            </div>
          )}

          <div style={{ background: '#111', padding: '18px', borderRadius: '12px', border: '1px solid #333', marginBottom: '18px' }}>
            <h3 style={{ color: '#fff', borderBottom: '1px dashed #444', paddingBottom: '10px', margin: '0 0 14px 0', textAlign: 'center' }}>Daily Breakdown</h3>
            {dailyBreakdown.length === 0 ? (
              <p style={{ color: '#888', fontStyle: 'italic', textAlign: 'center' }}>No shifts logged this week.</p>
            ) : (
              dailyBreakdown.map((log, idx) => {
                const hrsNum = parseFloat(log.hours) || 0;
                return (
                  <div
                    key={log.day}
                    style={{
                      marginBottom: idx < dailyBreakdown.length - 1 ? '12px' : '0',
                      paddingBottom: idx < dailyBreakdown.length - 1 ? '10px' : '0',
                      borderBottom: idx < dailyBreakdown.length - 1 ? '1px solid #1f1f1f' : 'none'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 'bold', color: '#10b981' }}>{log.day}</span>
                      <span style={{ fontWeight: 'bold', color: hrsNum > 0 ? '#fff' : '#94a3b8' }}>{formatHoursHM(hrsNum)}</span>
                    </div>
                    {log.shifts.map((s, i) => renderParsedShiftLine(s, `${log.day}_${i}`))}
                  </div>
                );
              })
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '16px', paddingTop: '12px', borderTop: '1px solid #333', fontSize: '1.08rem', fontWeight: 'bold' }}>
              <span>Total Logged:</span>
              <span style={{ color: '#10b981' }}>{formatHoursHM(totalHours)}</span>
            </div>
          </div>

          <div style={{ background: '#111', padding: '18px', borderRadius: '12px', border: '1px solid #333', marginBottom: '18px' }}>
            <h3 style={{ color: '#fff', borderBottom: '1px dashed #444', paddingBottom: '10px', margin: '0 0 14px 0', textAlign: 'center' }}>Financial Breakdown</h3>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#ccc', marginBottom: '8px' }}>
              <span>Gross Pay:</span><span>${financials.grossPay.toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#ef4444', marginBottom: '8px' }}>
              <span>Total Taxes/Deductions:</span><span>-${financials.totalDeductions.toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '14px', borderTop: '2px solid #333', paddingTop: '14px', fontSize: '1.25rem', fontWeight: 'bold' }}>
              <span>Take Home:</span><span style={{ color: '#10b981' }}>${financials.netPay.toFixed(2)}</span>
            </div>
          </div>

          <button onClick={saveToArchive} style={{ width: '100%', background: '#3b82f6', color: '#fff', border: 'none', padding: '15px', borderRadius: '8px', fontWeight: 'bold', fontSize: '1.05rem', marginBottom: '20px' }}>
            SAVE TO ARCHIVES
          </button>
        </div>
      )}
    </div>
  );
}
