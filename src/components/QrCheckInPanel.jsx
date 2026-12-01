import { useAuthStore } from '../store/authStore';
import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import apiClient from '../config/apiClient';

export default function QrCheckInPanel({ isAdmin: isAdminProp = false }) {
  const { user } = useAuthStore();
  const isAdmin = Boolean(isAdminProp || user?.is_admin || user?.role === 'admin');
  const [qrPayload, setQrPayload] = useState('');
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [lastScan, setLastScan] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiClient
      .get('/admin/checkin/badge-token')
      .then((res) => setQrPayload(res?.data?.qr_payload || ''))
      .catch(() => {});

    if (isAdmin) {
      apiClient
        .get('/sessions')
        .then((res) => {
          const list = res?.data?.data || res?.data?.sessions || res?.data || [];
          if (Array.isArray(list) && list.length) {
            setSessions(list);
            setSelectedSession(String(list[0].id));
          }
        })
        .catch(() => {});
    }
  }, [isAdmin]);

  const handleScanCheckIn = async (e) => {
    e.preventDefault();
    if (!scanInput.trim() || !selectedSession) {
      return toast.error('Select a session and enter or scan a QR pass');
    }
    setBusy(true);
    try {
      const res = await apiClient.post('/admin/checkin/scan', {
        qr_payload: scanInput.trim(),
        session_id: Number(selectedSession),
      });
      setLastScan(res.data);
      setScanInput('');
      toast.success(
        res.data.already_checked_in
          ? `${res.data.attendee_name} was already checked in`
          : `Checked in ${res.data.attendee_name} (+25 pts)`
      );
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Invalid QR pass');
    } finally {
      setBusy(false);
    }
  };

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
      toast.error(err?.response?.data?.detail || 'CSV export failed');
    } finally {
      setBusy(false);
    }
  };

  const qrImageUrl = qrPayload
    ? `https://api.qrserver.com/v1/create-qr-code/?size=180x180&color=111827&bgcolor=ffffff&data=${encodeURIComponent(qrPayload)}`
    : '';

  return (
    <div className="space-y-4">
      {/* Attendee Digital QR Pass */}
      <section className="bg-white border border-neutral-200 rounded-xl p-5 text-neutral-900 shadow-sm flex flex-col items-center text-center">
        <span className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500">
          Official Event Pass
        </span>
        <h3 className="text-base font-semibold text-neutral-900 mt-0.5">
          My Session Check-In QR
        </h3>
        {qrImageUrl ? (
          <div className="my-4 p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
            <img
              src={qrImageUrl}
              alt="Attendee Check-In QR Code"
              className="w-40 h-40 object-contain"
            />
          </div>
        ) : (
          <div className="my-4 w-40 h-40 rounded-xl bg-neutral-100 animate-pulse" />
        )}
        <p className="text-xs font-mono text-neutral-600 bg-neutral-100 px-3 py-1 rounded-md">
          {qrPayload || 'Generating pass...'}
        </p>
        <p className="text-[11px] text-neutral-500 mt-2">
          Present this code at any session door for instant check-in (+25 pts)
        </p>
      </section>

      {/* Organizer Check-In Scanner & CSV Export */}
      {isAdmin && (
        <section className="bg-white border border-neutral-200 rounded-xl p-5 text-neutral-900 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-neutral-900">
                Organizer Check-In & Analytics
              </h4>
              <p className="text-xs text-neutral-500">
                Verify attendee QR passes or export attendance logs
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={busy}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-neutral-900 text-white hover:bg-neutral-800 disabled:opacity-50 transition"
            >
              Download CSV
            </button>
          </div>

          <form onSubmit={handleScanCheckIn} className="space-y-2.5">
            <select
              value={selectedSession}
              onChange={(e) => setSelectedSession(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-neutral-50 border border-neutral-200 rounded-lg text-neutral-900"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <input
                type="text"
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Paste or scan EVENTAI:ID:SIG token..."
                className="flex-1 px-3 py-2 text-sm bg-neutral-50 border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white hover:bg-neutral-800 disabled:opacity-50 transition"
              >
                Check In
              </button>
            </div>
          </form>

          {lastScan && (
            <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-xs text-neutral-700">
              Verified: <strong>{lastScan.attendee_name}</strong> ({lastScan.attendee_email}) —{' '}
              {lastScan.session_title}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
