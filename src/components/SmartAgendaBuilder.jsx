import React, { useState } from 'react';
import toast from 'react-hot-toast';
import apiClient from '../config/apiClient';

const TOPIC_OPTIONS = [
  'AI Agents & LLMs',
  'Full-Stack & APIs',
  'Cloud & DevOps',
  'Product & Leadership',
  'Data & Analytics',
  'Networking',
];

export default function SmartAgendaBuilder() {
  const [selected, setSelected] = useState(['AI Agents & LLMs', 'Full-Stack & APIs']);
  const [customTopic, setCustomTopic] = useState('');
  const [agenda, setAgenda] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const toggleTopic = (topic) => {
    setSelected((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]
    );
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    const interests = [
      ...selected,
      ...customTopic
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ];
    if (!interests.length) {
      return toast.error('Pick at least one interest');
    }

    setLoading(true);
    try {
      const res = await apiClient.post('/ai/agenda/build', {
        interests,
        max_sessions: 5,
      });
      const items = res?.data?.agenda || [];
      setAgenda(items);
      toast.success(
        items.length
          ? `Built ${items.length} conflict-free sessions`
          : 'No matching sessions found yet'
      );
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not build agenda');
    } finally {
      setLoading(false);
    }
  };

  const handleExportIcs = async () => {
    if (!agenda.length) return;
    setExporting(true);
    try {
      const ids = agenda.map((item) => item.id).join(',');
      const res = await apiClient.get('/ai/agenda/export.ics', {
        params: { session_ids: ids },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(
        new Blob([res.data], { type: 'text/calendar;charset=utf-8' })
      );
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'eventai-agenda.ics');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Downloaded eventai-agenda.ics');
    } catch (err) {
      toast.error('Failed to export calendar file');
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl p-5 text-neutral-900 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="text-base font-semibold text-neutral-900">
            AI Personalized Agenda Builder
          </h3>
          <p className="text-xs text-neutral-500">
            Conflict-free schedule tailored to your interests + 1-tap calendar export
          </p>
        </div>
        {agenda.length > 0 && (
          <button
            type="button"
            onClick={handleExportIcs}
            disabled={exporting}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-neutral-900 text-white hover:bg-neutral-800 disabled:opacity-50 transition"
          >
            {exporting ? 'Exporting...' : 'Download .ics Calendar'}
          </button>
        )}
      </div>

      <form onSubmit={handleGenerate} className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {TOPIC_OPTIONS.map((topic) => {
            const active = selected.includes(topic);
            return (
              <button
                key={topic}
                type="button"
                onClick={() => toggleTopic(topic)}
                className={`px-3 py-1.5 text-xs rounded-full border transition ${
                  active
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : 'bg-neutral-100 text-neutral-700 border-neutral-200 hover:bg-neutral-200'
                }`}
              >
                {topic}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Optional extra interests (comma-separated)..."
            className="flex-1 px-3 py-2 text-sm bg-neutral-50 border border-neutral-200 rounded-lg text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white hover:bg-neutral-800 disabled:opacity-50 transition"
          >
            {loading ? 'Building...' : 'Build My Agenda'}
          </button>
        </div>
      </form>

      {agenda.length > 0 && (
        <div className="mt-5 space-y-2.5 border-t border-neutral-100 pt-4">
          {agenda.map((item, idx) => (
            <div
              key={item.id || idx}
              className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 flex flex-col gap-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-neutral-900">
                  {idx + 1}. {item.title}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded bg-neutral-200 text-neutral-700">
                  {item.category || 'Session'}
                </span>
              </div>
              <p className="text-xs text-neutral-600">{item.why}</p>
              <div className="text-[11px] text-neutral-500 flex flex-wrap gap-3 pt-0.5">
                {item.speaker && <span>Speaker: {item.speaker}</span>}
                {item.location && <span>Room: {item.location}</span>}
                {item.start_time && (
                  <span>{new Date(item.start_time).toLocaleString()}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
