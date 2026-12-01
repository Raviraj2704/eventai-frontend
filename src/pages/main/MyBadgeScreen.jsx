// ============================================================================
// Unified My Badge (My Code, Scan + Organizer Check-In, My Contacts)
// File: src/pages/main/MyBadgeScreen.jsx
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  ChevronLeft,
  Copy,
  Check,
  Download,
  QrCode,
  Zap,
  ZapOff,
  X,
  Mail,
  Phone,
  Users,
  LayoutGrid,
  Smartphone,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode } from 'html5-qrcode';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { useAuthStore } from '../../store/authStore';
import apiClient from '../../config/apiClient';

const QR_PREFIX = 'EVENTAI-USER:';
const SCANNER_ID = 'badge-scanner-region';

const TABS = [
  { key: 'code', label: 'My Code' },
  { key: 'scan', label: 'Scan' },
  { key: 'contacts', label: 'My Contacts' },
];

const getErrorMessage = (error, fallback) =>
  error?.data?.detail || error?.response?.data?.detail || error?.message || fallback;

const listFrom = (body, key) => {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body?.data?.[key])) return body.data[key];
  if (Array.isArray(body?.[key])) return body[key];
  return [];
};

const isCheckInToken = (text) => /^EVENTAI:\d+:[a-zA-Z0-9_-]+$/.test(String(text || '').trim());

const parseUserId = (text) => {
  const clean = String(text || '').trim();
  const passMatch = clean.match(/^EVENTAI:(\d+):[a-zA-Z0-9_-]+$/);
  if (passMatch) return Number(passMatch[1]);
  const legacyMatch = clean.match(/^EVENTAI-USER:(\d+)$/);
  if (legacyMatch) return Number(legacyMatch[1]);
  if (/^\d+$/.test(clean)) return Number(clean);
  return null;
};

const fullName = (u) =>
  u?.full_name ||
  [u?.first_name, u?.last_name].filter(Boolean).join(' ') ||
  u?.name ||
  u?.username ||
  (u?.email ? u.email.split('@')[0] : 'Attendee');

const initials = (u) =>
  fullName(u)
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'A';

const detectAdmin = (u) => {
  if (!u) return false;
  const role = String(u.role || '').toLowerCase();
  return Boolean(u.is_admin || u.isAdmin || role === 'admin' || role === 'organizer');
};

// ----------------------------------------------------------------------------
// My Code (Unified Event Pass + Contact QR)
// ----------------------------------------------------------------------------
function MyCodeTab({ user, qrPayload }) {
  const [copied, setCopied] = useState(false);

  if (!user) return <div className="py-16"><LoadingSpinner /></div>;

  const codeValue = qrPayload || `${QR_PREFIX}${user.id}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeValue);
      setCopied(true);
      toast.success('Pass ID copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Copy failed — long-press the pass ID to copy');
    }
  };

  return (
    <div className="flex flex-col items-center gap-5 py-6 animate-in fade-in duration-300">
      <div className="text-center">
        <span className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500">
          Official Event Pass & Contact Badge
        </span>
      </div>

      <div className="rounded-3xl border border-neutral-200 bg-white p-7 shadow-[0_8px_30px_rgb(0,0,0,0.06)] relative overflow-hidden">
        <div className="absolute top-0 left-0 w-8 h-8 border-t-[5px] border-l-[5px] border-[#111827] rounded-tl-3xl" />
        <div className="absolute bottom-0 right-0 w-8 h-8 border-b-[5px] border-r-[5px] border-[#111827] rounded-br-3xl" />
        <QRCodeSVG value={codeValue} size={210} level="M" fgColor="#111827" bgColor="#ffffff" />
      </div>

      <div className="flex items-center gap-2 max-w-full px-4">
        <p className="text-xs font-mono text-neutral-700 bg-neutral-100 border border-neutral-200 px-3 py-1.5 rounded-lg select-all truncate">
          {codeValue}
        </p>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#111827] text-white hover:bg-neutral-800 transition shrink-0"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <div className="text-center px-4">
        <p className="text-lg font-bold text-neutral-900">{fullName(user)}</p>
        {user.job_title && (
          <p className="text-[14px] font-medium text-neutral-700 mt-0.5">{user.job_title}</p>
        )}
        {user.company && (
          <p className="text-[13px] text-neutral-500 mt-0.5">{user.company}</p>
        )}
      </div>

      <p className="text-[12px] text-neutral-500 text-center px-8 leading-relaxed">
        Present this code at any session door for instant check-in (+25 pts) or let peers scan it to save your contact.
      </p>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Scan (Unified Camera Scanner: Session Check-In for Admins + Contact Exchange)
// ----------------------------------------------------------------------------
function ScanTab({
  isAdmin,
  scanMode,
  setScanMode,
  sessions,
  selectedSession,
  setSelectedSession,
  onScanCode,
  onDownloadCsv,
  lastCheckIn,
  busy,
}) {
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const scannerRef = useRef(null);
  const lastScannedRef = useRef({ text: '', time: 0 });
  const onScanRef = useRef(onScanCode);

  useEffect(() => {
    onScanRef.current = onScanCode;
  }, [onScanCode]);

  useEffect(() => {
    const scanner = new Html5Qrcode(SCANNER_ID);
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 240 },
        (text) => {
          const clean = String(text || '').trim();
          const now = Date.now();
          if (
            clean === lastScannedRef.current.text &&
            now - lastScannedRef.current.time < 2500
          ) {
            return;
          }
          if (!isCheckInToken(clean) && !parseUserId(clean)) {
            return;
          }
          lastScannedRef.current = { text: clean, time: now };
          onScanRef.current(clean);
        },
        () => {}
      )
      .then(() => {
        try {
          const caps = scanner.getRunningTrackCapabilities?.();
          setTorchSupported(Boolean(caps?.torch));
        } catch {
          setTorchSupported(false);
        }
      })
      .catch(() => toast.error('Camera permission is needed to scan'));

    return () => {
      scanner
        .stop()
        .catch(() => {})
        .then(() => {
          try {
            scanner.clear();
          } catch {
            /* already cleared */
          }
        });
    };
  }, []);

  const toggleTorch = async () => {
    try {
      const next = !torchOn;
      await scannerRef.current?.applyVideoConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      toast.error('Flash is not available on this device');
    }
  };

  const submitManual = (e) => {
    e.preventDefault();
    const clean = manualValue.trim();
    if (!clean) {
      return toast.error('Enter a pass token or user ID');
    }
    if (scanMode === 'checkin' && isAdmin) {
      if (!isCheckInToken(clean)) {
        return toast.error('Paste a valid EVENTAI:ID:SIG pass token');
      }
    } else if (!parseUserId(clean)) {
      return toast.error('Enter a valid pass token or numeric ID');
    }
    setManualOpen(false);
    setManualValue('');
    onScanCode(clean);
  };

  return (
    <div className="flex flex-col gap-4 animate-in fade-in duration-300 pt-3">
      {/* Organizer Controls (Only visible to Admins) */}
      {isAdmin && (
        <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-neutral-200/80 p-0.5">
              <button
                type="button"
                onClick={() => setScanMode('checkin')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                  scanMode === 'checkin'
                    ? 'bg-[#111827] text-white shadow-sm'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Session Check-In
              </button>
              <button
                type="button"
                onClick={() => setScanMode('contact')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                  scanMode === 'contact'
                    ? 'bg-[#111827] text-white shadow-sm'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Save Contact
              </button>
            </div>

            <button
              type="button"
              onClick={onDownloadCsv}
              disabled={busy}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-neutral-300 text-neutral-800 hover:bg-neutral-100 disabled:opacity-50 transition"
            >
              <Download size={13} />
              CSV
            </button>
          </div>

          {scanMode === 'checkin' && (
            <select
              value={selectedSession}
              onChange={(e) => setSelectedSession(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-white border border-neutral-200 rounded-xl text-neutral-900 focus:outline-none focus:border-neutral-500"
            >
              {sessions.length === 0 && <option value="">Loading sessions...</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Live Camera Scanner */}
      <div className="relative w-full aspect-square rounded-3xl overflow-hidden bg-black shadow-lg border-2 border-neutral-100">
        <div id={SCANNER_ID} className="w-full h-full" />
        {torchSupported && (
          <button
            type="button"
            onClick={toggleTorch}
            aria-label={torchOn ? 'Turn flash off' : 'Turn flash on'}
            className="absolute top-4 right-4 bg-white/90 rounded-full p-2.5 text-neutral-900 shadow-md hover:bg-white transition"
          >
            {torchOn ? <ZapOff size={20} /> : <Zap size={20} />}
          </button>
        )}
      </div>

      {/* Last Verified Check-In Banner */}
      {isAdmin && scanMode === 'checkin' && lastCheckIn && (
        <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs text-neutral-700">
          Verified: <strong>{lastCheckIn.attendee_name}</strong> ({lastCheckIn.attendee_email}) —{' '}
          {lastCheckIn.session_title}
        </div>
      )}

      <div className="flex items-center gap-4 text-[12px] font-bold text-neutral-400 uppercase tracking-widest px-4">
        <div className="flex-1 h-px bg-neutral-200" />
        OR
        <div className="flex-1 h-px bg-neutral-200" />
      </div>

      <button
        type="button"
        onClick={() => setManualOpen(true)}
        disabled={busy}
        className="w-full rounded-2xl bg-[#111827] text-white py-3.5 text-[15px] font-bold shadow-md hover:bg-neutral-800 disabled:opacity-50 transition"
      >
        {isAdmin && scanMode === 'checkin' ? 'Paste Pass ID Manually' : 'Add Manually'}
      </button>

      {/* Manual Entry Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <form
            onSubmit={submitManual}
            className="w-full max-w-[340px] bg-white rounded-3xl p-6 flex flex-col items-center relative shadow-2xl animate-in zoom-in-95 duration-200"
          >
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-600 bg-neutral-50 p-1.5 rounded-full transition-colors"
            >
              <X size={18} />
            </button>

            <div className="w-12 h-12 bg-neutral-100 text-[#111827] rounded-full flex items-center justify-center mb-4 mt-2">
              <QrCode size={24} />
            </div>

            <h3 className="text-[17px] font-bold text-neutral-900 mb-1">
              {isAdmin && scanMode === 'checkin' ? 'Manual Check-In' : 'Enter Badge Code'}
            </h3>
            <p className="text-[13px] text-neutral-500 text-center mb-5 leading-relaxed">
              {isAdmin && scanMode === 'checkin'
                ? 'Paste the attendee EVENTAI:ID:SIG pass token to verify and check them in.'
                : 'Paste the badge pass ID or numeric user ID to save this contact.'}
            </p>

            <div className="w-full mb-5">
              <input
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                placeholder="e.g. EVENTAI:2:875ae4cf..."
                className="w-full rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-3.5 text-[14px] font-medium text-neutral-800 placeholder:text-neutral-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#111827]/20 focus:border-[#111827] transition-all"
                autoFocus
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#111827] text-white py-3.5 text-[14px] font-bold shadow-md hover:bg-neutral-800 disabled:opacity-50 transition"
            >
              {isAdmin && scanMode === 'checkin' ? 'Verify & Check In' : 'Submit Code'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Scanned Profile (Contact Exchange)
// ----------------------------------------------------------------------------
function ScannedProfile({ user, onScanAgain }) {
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const saveContact = async () => {
    setSaving(true);
    try {
      await apiClient.post(`/connections/scan/${user.id}`);
      toast.success('Contact saved');
      onScanAgain();
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not save contact'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="py-4 px-1 flex flex-col items-center animate-in fade-in zoom-in-95 duration-300">
      <div className="w-full bg-neutral-50 rounded-[24px] border border-neutral-200 p-5 flex flex-col relative overflow-hidden">
        <div className="flex justify-between items-start mb-5">
          <h2 className="text-[16px] font-bold text-neutral-900">User Profile</h2>
          <button
            onClick={onScanAgain}
            className="text-neutral-400 hover:text-neutral-700 bg-white p-1.5 rounded-full transition-colors shadow-sm"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex gap-4 items-center mb-6 bg-white p-4 rounded-2xl shadow-sm border border-neutral-100">
          <div className="w-[60px] h-[60px] shrink-0 rounded-full bg-[#111827] text-white flex items-center justify-center text-xl font-bold overflow-hidden border-2 border-white shadow-sm">
            {user.avatar_url ? (
              <img src={user.avatar_url} alt={fullName(user)} className="w-full h-full object-cover" />
            ) : (
              initials(user)
            )}
          </div>
          <div className="flex flex-col min-w-0">
            <h3 className="text-[17px] font-bold text-neutral-900 truncate">{fullName(user)}</h3>
            {user.job_title && (
              <p className="text-[13px] font-medium text-neutral-700 truncate mt-0.5">{user.job_title}</p>
            )}
            {user.company && (
              <p className="text-[12px] text-neutral-500 truncate mt-0.5">{user.company}</p>
            )}
          </div>
        </div>

        <div className="space-y-3 mb-6 px-2">
          {user.email && (
            <div className="flex items-center gap-3 text-[13px] text-neutral-700 font-medium">
              <Mail size={16} className="text-neutral-400 shrink-0" />
              <span className="truncate">{user.email}</span>
            </div>
          )}
          {user.phone && (
            <div className="flex items-center gap-3 text-[13px] text-neutral-700 font-medium">
              <Phone size={16} className="text-neutral-400 shrink-0" />
              <span className="truncate">{user.phone}</span>
            </div>
          )}
        </div>

        <div className="mb-7">
          <label className="block text-[13px] font-bold text-neutral-900 mb-2 px-1">Add notes</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Where did you meet? What did you discuss?"
            rows={3}
            className="w-full rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px] text-neutral-800 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#111827]/20 focus:border-[#111827] transition-all resize-none shadow-sm"
          />
        </div>

        <button
          type="button"
          onClick={saveContact}
          disabled={saving}
          className="w-full rounded-xl bg-[#111827] text-white py-3.5 text-[15px] font-bold shadow-md hover:bg-neutral-800 transition disabled:opacity-70 flex items-center justify-center gap-2"
        >
          {saving ? 'Saving...' : 'Save Contact'}
        </button>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------
// My Contacts
// ----------------------------------------------------------------------------
function ContactsTab() {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/connections/contacts')
      .then((res) => {
        if (!cancelled) setContacts(listFrom(res?.data, 'contacts'));
      })
      .catch((error) => {
        if (!cancelled) toast.error(getErrorMessage(error, 'Could not load contacts'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const exportCsv = () => {
    const people = contacts.map((c) => c.user ?? c);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = people.map((u) =>
      [fullName(u), u.email, u.phone, u.company, u.job_title].map(esc).join(',')
    );
    const csv = ['Name,Email,Phone,Company,Designation', ...rows].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-contacts.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="py-16"><LoadingSpinner /></div>;

  return (
    <div className="flex flex-col gap-4 animate-in fade-in duration-300 pt-2">
      <div className="flex items-center justify-between px-1">
        <button className="flex items-center gap-1.5 px-3.5 py-1.5 border border-neutral-300 rounded-full bg-white text-[12px] font-bold text-neutral-700 shadow-sm">
          <Users size={14} className="text-neutral-500" />
          All Contacts
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={contacts.length === 0}
          className="flex items-center gap-1.5 px-3.5 py-1.5 border border-neutral-300 rounded-full bg-white text-[12px] font-bold text-neutral-700 shadow-sm disabled:opacity-40 transition"
        >
          <Download size={14} className="text-neutral-500" />
          Export
        </button>
      </div>

      <h3 className="text-[14px] font-bold text-neutral-900 px-1 mt-1 mb-1">
        Total Count ({contacts.length})
      </h3>

      {contacts.length === 0 ? (
        <div className="text-center py-16 bg-neutral-50 rounded-3xl border border-neutral-100 mt-2">
          <QrCode size={40} className="mx-auto text-neutral-300 mb-3" />
          <p className="text-[14px] text-neutral-500 px-8 leading-relaxed">
            No contacts yet. Scan someone's badge to save them here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {contacts.map((c, idx) => {
            const u = c.user ?? c;
            const note = c.note || c.notes;
            const isFirst = idx === 0;

            return (
              <div
                key={u.id || idx}
                className="bg-neutral-50 rounded-[20px] p-4 flex flex-col gap-3 relative border border-neutral-200"
              >
                <div className="absolute top-4 right-4 text-neutral-300">
                  {isFirst ? <LayoutGrid size={18} /> : <Users size={18} />}
                </div>

                <div className="flex items-start gap-3.5 pr-8">
                  <div className="w-[48px] h-[48px] shrink-0 rounded-full bg-[#111827] text-white flex items-center justify-center font-bold overflow-hidden shadow-sm">
                    {u.avatar_url ? (
                      <img src={u.avatar_url} alt={fullName(u)} className="w-full h-full object-cover" />
                    ) : (
                      initials(u)
                    )}
                  </div>
                  <div>
                    <p className="text-[14px] font-bold text-neutral-900">{fullName(u)}</p>
                    <p className="text-[12px] text-neutral-500 mt-0.5">{u.job_title || 'Attendee'}</p>
                    <p className="text-[12px] text-neutral-500">{u.company || ''}</p>
                  </div>
                </div>

                <div className="flex items-end justify-between mt-1">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[12px] text-neutral-600 font-medium">
                      <Mail size={14} className="text-neutral-400 shrink-0" />
                      <span className="truncate max-w-[170px]">{u.email || 'Email missing'}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[12px] text-neutral-600 font-medium">
                      <Phone size={14} className="text-neutral-400 shrink-0" />
                      {u.phone || 'Phone missing'}
                    </div>
                  </div>

                  <button className="flex items-center gap-1.5 bg-white border border-neutral-200 shadow-sm rounded-lg px-3 py-1.5 text-[12px] font-bold text-neutral-700 hover:bg-neutral-50">
                    <Smartphone size={14} className="text-neutral-600" /> Add
                  </button>
                </div>

                {note && (
                  <div className="mt-2 pt-3 border-t border-neutral-200">
                    <p className="text-[11px] text-neutral-500 leading-relaxed pr-2">
                      <span className="font-bold text-neutral-700">Note : </span>
                      {note}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------
// Main Screen
// ----------------------------------------------------------------------------
export default function MyBadgeScreen() {
  const navigate = useNavigate();
  const { user: storeUser } = useAuthStore();

  const [tab, setTab] = useState('code');
  const [me, setMe] = useState(storeUser || null);
  const [qrPayload, setQrPayload] = useState('');
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState('');
  const [scanMode, setScanMode] = useState('contact');
  const [scanLoading, setScanLoading] = useState(false);
  const [scanned, setScanned] = useState(null);
  const [lastCheckIn, setLastCheckIn] = useState(null);
  const [busy, setBusy] = useState(false);

  const isAdmin = detectAdmin(me) || detectAdmin(storeUser);

  useEffect(() => {
    apiClient
      .get('/auth/me')
      .then((res) => {
        const body = res?.data;
        const u = body?.data ?? body?.user ?? body;
        if (u) setMe(u);
      })
      .catch(() => {});

    apiClient
      .get('/admin/checkin/badge-token')
      .then((res) => setQrPayload(res?.data?.qr_payload || ''))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    setScanMode('checkin');
    apiClient
      .get('/sessions')
      .then((res) => {
        const list = res?.data?.data || res?.data?.sessions || res?.data || [];
        if (Array.isArray(list) && list.length) {
          setSessions(list);
          setSelectedSession((prev) => prev || String(list[0].id));
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const handleScanCode = useCallback(
    async (rawText) => {
      if (isAdmin && scanMode === 'checkin') {
        if (!selectedSession) {
          return toast.error('Select a session first');
        }
        if (!isCheckInToken(rawText)) {
          return toast.error('Scan an official EVENTAI:ID:SIG pass for check-in');
        }
        setBusy(true);
        try {
          const res = await apiClient.post('/admin/checkin/scan', {
            qr_payload: rawText,
            session_id: Number(selectedSession),
          });
          setLastCheckIn(res.data);
          toast.success(
            res.data.already_checked_in
              ? `${res.data.attendee_name} was already checked in`
              : `Checked in ${res.data.attendee_name} (+25 pts)`
          );
        } catch (err) {
          toast.error(getErrorMessage(err, 'Invalid QR pass'));
        } finally {
          setBusy(false);
        }
        return;
      }

      const id = parseUserId(rawText);
      if (!id) {
        return toast.error('This is not an EventAI badge code');
      }
      setScanLoading(true);
      try {
        const res = await apiClient.get(`/users/${id}`);
        const body = res?.data;
        setScanned(body?.data ?? body);
      } catch (error) {
        toast.error(getErrorMessage(error, 'Profile not found'));
      } finally {
        setScanLoading(false);
      }
    },
    [isAdmin, scanMode, selectedSession]
  );

  const handleDownloadCsv = async () => {
    setBusy(true);
    try {
      const res = await apiClient.get('/admin/analytics/attendance.csv', {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(
        new Blob([res.data], { type: 'text/csv;charset=utf-8' })
      );
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'eventai-attendance.csv');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Downloaded eventai-attendance.csv');
    } catch (err) {
      toast.error(getErrorMessage(err, 'CSV export failed'));
    } finally {
      setBusy(false);
    }
  };

  const resetScan = useCallback(() => setScanned(null), []);

  const renderScan = () => {
    if (scanLoading) return <div className="py-24 flex justify-center"><LoadingSpinner /></div>;
    if (scanned) return <ScannedProfile user={scanned} onScanAgain={resetScan} />;
    return (
      <ScanTab
        isAdmin={isAdmin}
        scanMode={scanMode}
        setScanMode={setScanMode}
        sessions={sessions}
        selectedSession={selectedSession}
        setSelectedSession={setSelectedSession}
        onScanCode={handleScanCode}
        onDownloadCsv={handleDownloadCsv}
        lastCheckIn={lastCheckIn}
        busy={busy}
      />
    );
  };

  return (
    <div className="min-h-screen bg-white max-w-[430px] mx-auto pb-28 font-sans">
      {/* Header */}
      <div className="bg-white text-neutral-900 px-5 pt-5 pb-3 flex items-center gap-3 border-b border-neutral-100 sticky top-0 z-20">
        <button
          type="button"
          onClick={() => navigate('/profile')}
          aria-label="Back"
          className="text-neutral-800 hover:text-black transition-colors"
        >
          <ChevronLeft size={26} strokeWidth={2.5} />
        </button>
        <h1 className="text-[20px] font-bold tracking-tight">My Badge</h1>
      </div>

      {/* Tabs */}
      <div className="flex justify-between px-6 pt-5 pb-0 border-b border-neutral-100">
        {TABS.map((t) => {
          const isActive = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setScanned(null);
              }}
              className={`pb-3 text-[15px] font-bold transition-colors border-b-2 ${
                isActive
                  ? 'text-[#111827] border-[#111827]'
                  : 'text-neutral-400 border-transparent hover:text-neutral-600'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="px-5 pt-4">
        {tab === 'code' && <MyCodeTab user={me} qrPayload={qrPayload} />}
        {tab === 'scan' && renderScan()}
        {tab === 'contacts' && <ContactsTab />}
      </div>
    </div>
  );
}
